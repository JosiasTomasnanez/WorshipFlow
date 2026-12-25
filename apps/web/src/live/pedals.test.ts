import { afterEach, describe, expect, it, vi } from "vitest";
import { callFor, listedKeys } from "./keys";
import { pressOf } from "./midi";
import { pressName, savedPedals, savePedals, withPedal } from "./pedals";

const midi = (...bytes: number[]) => new Uint8Array(bytes);

describe("lo que hace cada pedal", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("sin elegir nada, lo de siempre", () => {
    expect(callFor("PageDown", [])).toEqual({ own: false, deed: "advance" });
    expect(callFor("x", [])).toBeNull();
    expect(callFor("midi 1 note 60", [])).toBeNull();
  });

  it("lo elegido va primero, y se puede volver atrás", () => {
    const one = withPedal([], "PageDown", "next");
    expect(callFor("PageDown", one)).toEqual({ own: true, deed: "next" });
    const two = withPedal(withPedal(one, "midi 1 note 36", "band"), "PageDown", "nothing");
    expect(two).toEqual([
      { press: "PageDown", deed: "nothing" },
      { press: "midi 1 note 36", deed: "band" },
    ]);
    expect(withPedal(two, "PageDown", null)).toEqual([two[1]]);
  });

  it("en la ayuda va lo que eligieron, y no lo que cambiaron", () => {
    const pedals = [
      { press: "PageDown", deed: "next" },
      { press: "ArrowDown", deed: "next" },
      { press: "PageUp", deed: "previous" },
    ] as const;
    const labels = listedKeys(pedals).map(({ label }) => label);
    expect(labels.slice(0, 4)).toEqual(["Page Down", "↓", "Page Up", "Espacio"]);
    expect(labels).not.toContain("Pedal derecho");
    // Una de las dos teclas del izquierdo sigue haciendo lo de siempre.
    expect(labels).toContain("Pedal izquierdo");
  });

  it("queda guardado, y lo que no entiende no molesta", () => {
    const memory = new Map<string, string>();
    vi.stubGlobal("localStorage", {
      getItem: (key: string) => memory.get(key) ?? null,
      setItem: (key: string, value: string) => memory.set(key, value),
      removeItem: (key: string) => memory.delete(key),
    });
    expect(savedPedals()).toEqual([]);
    savePedals([{ press: "b", deed: "pad" }]);
    expect(savedPedals()).toEqual([{ press: "b", deed: "pad" }]);
    savePedals([]);
    expect(memory.size).toBe(0);
    for (const odd of ['"hola"', '[{"press":"b","deed":"toString"},null,7,{"deed":"pad"}]']) {
      memory.set("pedales", odd);
      expect(savedPedals()).toEqual([]);
    }
  });

  it("cada uno se llama como en el equipo", () => {
    const names = [" ", "PageDown", "b", "F5", "midi 1 note 60", "midi 2 control 64"].map(
      pressName,
    );
    expect(names).toEqual(["Espacio", "Page Down", "B", "F5", "Nota Do (60)", "Control 64"]);
    // Las pedaleras los cuentan desde uno.
    expect(pressName("midi 1 program 0")).toBe("Programa 1");
  });
});

describe("lo que llega por MIDI", () => {
  it("apretar una nota avisa, y soltarla no", () => {
    const held = new Set<string>();
    expect(pressOf(midi(0x90, 36, 100), held)).toBe("midi 1 note 36");
    // Hay teclados que sueltan así, con fuerza cero.
    expect(pressOf(midi(0x90, 36, 0), held)).toBeNull();
    expect(pressOf(midi(0x80, 36, 64), held)).toBeNull();
    expect(pressOf(midi(0x93, 36, 1), held)).toBe("midi 4 note 36");
  });

  it("un pedal que baja de a poco avisa una sola vez, hasta que lo sueltan", () => {
    const held = new Set<string>();
    const values = [0, 30, 63, 64, 90, 127, 100, 64, 20, 0, 127];
    const heard = values.map((value) => pressOf(midi(0xb0, 64, value), held) !== null);
    expect(heard.flatMap((yes, at) => (yes ? [values[at]] : []))).toEqual([64, 127]);
    expect(heard[3]).toBe(true);
    // Otro control no se confunde con este.
    expect(pressOf(midi(0xb0, 65, 127), held)).toBe("midi 1 control 65");
  });

  it("un cambio de programa también sirve, y lo demás se deja pasar", () => {
    const held = new Set<string>();
    expect(pressOf(midi(0xc0, 4), held)).toBe("midi 1 program 4");
    for (const other of [midi(0xf8), midi(0xe0, 0, 64), midi(0xd0, 90), midi(), null]) {
      expect(pressOf(other, held)).toBeNull();
    }
  });
});
