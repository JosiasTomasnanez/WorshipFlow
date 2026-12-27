import { beforeEach, describe, expect, it, vi } from "vitest";
import { workshop } from "../song/workshop";
import { recall, remember } from "../ui/memory";
import type { separate } from "./separate";
import { Splitter, type Splitting } from "./splitter";

const kept = new Map<string, string>();
beforeEach(() => {
  kept.clear();
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => kept.get(key) ?? null,
    setItem: (key: string, value: string) => kept.set(key, value),
    removeItem: (key: string) => kept.delete(key),
  });
});

type Options = NonNullable<Parameters<typeof separate>[1]>;

/** Hace de separación: queda trabajando hasta que se le dice cómo termina. */
function setup() {
  const asked: { id: string; options: Options; end: (how?: Error | false) => void }[] = [];
  const work: typeof separate = (id, options = {}) =>
    new Promise((resolve, reject) => {
      const { signal } = options;
      const end = (how: Error | boolean = true) =>
        typeof how === "boolean" ? resolve(how) : reject(how);
      signal?.addEventListener("abort", () => reject(signal.reason));
      asked.push({ id, options, end });
    });
  const splitter = new Splitter(work);
  const steps = () =>
    splitter.all().map((one) => `${one.title}: ${paused(one) ? "en pausa" : one.step}`);
  return { splitter, asked, steps };
}
const paused = (one: Splitting) => one.step === "working" && one.paused;
const settle = () => new Promise((resolve) => setTimeout(resolve));

const FIRST = { id: "a", title: "Firme" };
const SECOND = { id: "b", title: "Barrilete" };

describe("separar mientras se usa la app para otra cosa", () => {
  it("va de a una, y las demás esperan", async () => {
    const { splitter, asked, steps } = setup();
    splitter.add(FIRST);
    splitter.add(SECOND);
    splitter.add(FIRST);
    expect(steps()).toEqual(["Firme: working", "Barrilete: waiting"]);
    asked[0]?.end();
    await settle();
    expect(asked.map(({ id }) => id)).toEqual(["a", "b"]);
    expect(steps()).toEqual(["Barrilete: working", "Firme: done"]);
    asked[1]?.end();
    await settle();
    expect(steps()).toEqual(["Firme: done", "Barrilete: done"]);
    splitter.forget("a");
    expect(steps()).toEqual(["Barrilete: done"]);
    expect(recall("separando")).toBeNull();
  });

  it("cuando el equipo hace falta para tocar para, y después sigue", async () => {
    const { splitter, asked, steps } = setup();
    splitter.add(FIRST);
    asked[0]?.options.onProgress?.({ doing: "Escuchando", part: 0.4, left: null });
    await expect.poll(() => splitter.all()[0]).toMatchObject({ stage: { part: 0.4 } });
    const [free, other] = [splitter.hold(), splitter.hold()];
    await settle();
    expect(steps()).toEqual(["Firme: en pausa"]);
    // No parece que haya empezado de nuevo.
    expect(splitter.all()[0]).toMatchObject({ stage: { part: 0.4 } });
    free();
    free();
    await settle();
    expect(asked).toHaveLength(1);
    other();
    await settle();
    expect(asked).toHaveLength(2);
    expect(steps()).toEqual(["Firme: working"]);
    // Lo que todavía diga la que se frenó no cuenta.
    asked[0]?.options.onProgress?.({ doing: "Escuchando", part: 0.1, left: null });
    expect(splitter.all()[0]).toMatchObject({ stage: { part: 0.4 } });
  });

  it("mientras tanto no se preparan otros tonos, y al terminar sí", async () => {
    const free = vi.fn();
    const hold = vi.spyOn(workshop, "hold").mockReturnValue(free);
    const { splitter, asked } = setup();
    splitter.add(FIRST);
    expect([hold.mock.calls.length, free.mock.calls.length]).toEqual([1, 0]);
    asked[0]?.end();
    await settle();
    expect([hold.mock.calls.length, free.mock.calls.length]).toEqual([1, 1]);
    hold.mockRestore();
  });

  it("si se arrepienten la deja, y sigue con la otra", async () => {
    const { splitter, asked, steps } = setup();
    splitter.add(FIRST);
    splitter.add(SECOND);
    splitter.cancel("a");
    await settle();
    expect(asked[0]?.options.signal?.aborted).toBe(true);
    expect(steps()).toEqual(["Barrilete: working"]);
    splitter.cancel("b");
    await settle();
    expect(steps()).toEqual([]);
    expect(recall("separando")).toBeNull();
  });

  it("la que falla lo dice, no frena a las demás y se puede probar de nuevo", async () => {
    const { splitter, asked, steps } = setup();
    splitter.add(FIRST);
    splitter.add(SECOND);
    asked[0]?.end(new Error("algo"));
    await settle();
    expect(steps()).toEqual(["Barrilete: working", "Firme: failed"]);
    splitter.add(FIRST);
    expect(steps()).toEqual(["Barrilete: working", "Firme: waiting"]);
  });

  it("si cierran la app, al abrirla retoma", async () => {
    setup().splitter.add(FIRST);
    const { splitter, asked, steps } = setup();
    splitter.resume();
    splitter.resume();
    await settle();
    expect(asked.map(({ id }) => id)).toEqual(["a"]);
    expect(steps()).toEqual(["Firme: working"]);
  });

  it("si la borraron mientras esperaba, no dice nada", async () => {
    const { splitter, asked, steps } = setup();
    splitter.add(FIRST);
    asked[0]?.end(false);
    await settle();
    expect(steps()).toEqual([]);
  });

  it("si siempre se corta, deja de insistir", async () => {
    setup().splitter.add(FIRST);
    for (let time = 1; time <= 3; time++) {
      const { splitter, asked } = setup();
      splitter.resume();
      expect(asked).toHaveLength(1);
    }
    const { splitter, asked, steps } = setup();
    splitter.resume();
    expect(asked).toHaveLength(0);
    expect(steps()).toEqual(["Firme: failed"]);
    // Y no lo vuelve a decir cada vez.
    const next = setup();
    next.splitter.resume();
    expect(next.steps()).toEqual([]);
  });

  it("si se corta sin avanzar sigue con un hilo solo, y si avanza no cuenta como cortada", () => {
    setup().splitter.add(FIRST);
    const careful: (boolean | undefined)[] = [];
    for (let time = 1; time <= 6; time++) {
      const { splitter, asked } = setup();
      splitter.resume();
      careful.push(asked[0]?.options.careful);
      if (time === 2) asked[0]?.options.onNoted?.();
    }
    expect(careful).toEqual([false, true, false, true, true, undefined]);
  });

  it("lo que haya guardado otra versión no la rompe", () => {
    for (const saved of [5, "a", [null, 3, { id: 4 }, { title: "Sola" }], { id: "a" }]) {
      remember("separando", saved);
      const { splitter, steps } = setup();
      splitter.resume();
      expect(steps()).toEqual([]);
    }
  });
});
