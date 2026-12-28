import { beforeEach, describe, expect, it, vi } from "vitest";
import { type Arrangement, type Item, LONGEST, type Part, recorded } from "./arrangement";
import {
  type Arrangements,
  added,
  arrangementIn,
  followed,
  keepUnfinished,
  LONGEST_TITLE,
  piecesOf,
  rearrange,
  reorders,
  retitled,
  saveArrangements,
  savedArrangements,
  unfinished,
  variantIn,
  without,
} from "./arrangements";
import { demoSong } from "./demo";
import { cut, type Draft, join } from "./draft";

/** Cuatro partes de cuatro compases. */
const BARS = 16;
const parts = [0, 4, 8, 12].map(
  (bar, at): Part => ({ bar, name: `Parte ${at + 1}`, kind: "verse", early: 0 }),
);
const short = { id: "a", name: "Corto", order: [0, 3] };
const special = { id: "b", name: "Domingo 27 de diciembre", order: [1, 1, "pad"], setlist: "s1" };
const all: Arrangements = {
  parts,
  order: [0, 1, 2, 3],
  others: [short, special as Arrangements["others"][0]],
};
const names = ({ others }: Arrangements) => others.map(({ name }) => name);
/** Como se lo cambia desde la pantalla, parado en ese compás. */
const at = (bar: number, { parts, order }: Arrangement = all): Draft => ({
  ...{ parts, order, bar },
  chosen: 0,
});

describe("los órdenes de una canción", () => {
  it("mientras no cambie, cada uno es siempre el mismo objeto: así no se la abre de nuevo", () => {
    expect(arrangementIn(all)).toEqual({ parts, order: all.order });
    expect(arrangementIn(all, "a")).toEqual({ parts, order: [0, 3] });
    const other = rearrange(all, special, { parts, order: [2] }, BARS);
    expect(arrangementIn(other, "a")).toBe(arrangementIn(all, "a"));
    expect(arrangementIn(other)).toBe(arrangementIn(all));
    expect(arrangementIn(other, "b").order).toEqual([2]);
    // Guardarlo sin haber cambiado nada, tampoco.
    const again = rearrange(all, short, { parts: [...parts], order: [0, 3] }, BARS);
    expect(arrangementIn(again, "a")).toBe(arrangementIn(all, "a"));
  });

  it("si borraron el que iba, va como siempre", () => {
    expect(arrangementIn(without(all, "a"), "a")).toBe(arrangementIn(all));
    expect(names(without(all, "a"))).toEqual(["Domingo 27 de diciembre"]);
  });

  it("al armar uno los demás siguen igual, y si es nuevo va primero", () => {
    const usual = rearrange(all, undefined, { parts, order: [3, 2] }, BARS);
    expect(usual).toEqual({ ...all, order: [3, 2] });
    const own = { id: "c", name: "Domingo 3 de enero", setlist: "s2" };
    const more = rearrange(all, own, { parts, order: [1] }, BARS);
    expect(more).toEqual({ ...all, others: [{ ...own, order: [1] }, ...all.others] });
  });

  it("uno nuevo empieza igual a otro, y hasta que lo arman se nota que falta", () => {
    const more = added(all, { id: "c", name: "Largo" }, "a");
    expect(more.others[0]).toEqual({ id: "c", name: "Largo", order: [0, 3], fresh: true });
    const done = rearrange(more, { id: "c", name: "Largo" }, { parts, order: [0, 3] }, BARS);
    expect(variantIn(done, "c")).toEqual({ id: "c", name: "Largo", order: [0, 3] });
    expect(added(all, { id: "c", name: "Largo" }).others[0]?.order).toBe(all.order);
  });

  it("no hay dos que se llamen igual, ni uno sin nombre o con uno que no entre", () => {
    const named = (...names: string[]) =>
      names.reduce((now, name, index) => added(now, { id: `${index}`, name }), all);
    expect(names(named("corto", "  Corto ", "siempre", " ")).slice(0, 4)).toEqual([
      "Otro",
      "siempre 2",
      "Corto 3",
      "corto 2",
    ]);
    const long = names(named("x".repeat(80), "x".repeat(80))).slice(0, 2);
    expect(new Set(long).size).toBe(2);
    expect(long.every((name) => name.length <= LONGEST_TITLE)).toBe(true);
  });

  it("al cambiarle el nombre puede quedar el mismo, y ya no es de un solo repertorio", () => {
    expect(names(retitled(all, "a", "Corto"))).toEqual(names(all));
    expect(variantIn(retitled(all, "b", " Con  testimonio "), "b")).toEqual({
      ...{ id: "b", name: "Con testimonio" },
      order: [1, 1, "pad"],
    });
  });
});

describe("con otros cortes, los órdenes dicen lo mismo", () => {
  const follow = (order: readonly Item[], now: Arrangement) =>
    rearrange({ ...all, order }, short, now, BARS).order;

  it("una parte cortada en dos va con las dos mitades", () => {
    const now = cut(at(6));
    expect(now.parts.map(({ bar }) => bar)).toEqual([0, 4, 6, 8, 12]);
    expect(follow([0, 1, 2, 3], now)).toEqual([0, 1, 2, 3, 4]);
    expect(follow([3, 1, "click", 1], now)).toEqual([4, 1, 2, "click", 1, 2]);
  });

  it("dos que ahora son una van una sola vez si iban juntas, y si iba una, va entera", () => {
    const now = join(at(8));
    expect(now.parts.map(({ bar }) => bar)).toEqual([0, 4, 12]);
    expect(follow([0, 1, 2, 3], now)).toEqual([0, 1, 2]);
    expect(follow([1, 2, 1, 2, 2], now)).toEqual([1, 1, 1]);
    expect(follow([2, 0, "pad", 1], now)).toEqual([1, 0, "pad", 1]);
  });

  it("es lo mismo que hace la pantalla con el que se está armando", () => {
    for (const change of [cut, join]) {
      for (const bar of [4, 6, 8, 11, 12]) {
        for (const order of [[0, 1, 2, 3], [1, 2, 2, "click", 1], [3, 3, 2], [0]] as Item[][]) {
          const now = change({ ...at(bar), order });
          expect(follow(order, now), `${change.name} ${bar} ${order}`).toEqual(now.order);
          expect(reorders({ parts, order }, now, BARS)).toBe(false);
        }
      }
    }
  });

  it("si solo se corrió un corte o se cambió un nombre, no cambia nada", () => {
    const moved = parts.map((part) => (part.bar === 8 ? { ...part, bar: 9 } : part));
    expect(follow([2, 1, 0], { parts: moved, order: [0] })).toEqual([2, 1, 0]);
    const named = parts.map((part) => ({ ...part, name: "Coro" }));
    const order = [2, 1];
    expect(follow(order, { parts: named, order: [0] })).toBe(order);
  });

  it("lo que quedó afuera se va, y nunca es más largo de lo que entra", () => {
    // De lo grabado queda del compás 4 al 12: la primera y la última no están más.
    const pieces = piecesOf([-4, 0, 4, 8, 12], [0, 4, 8]);
    expect(pieces).toEqual([[], [0], [1], []]);
    expect(followed([0, 1, "pad", 2, 3, 1], pieces)).toEqual([0, "pad", 1, 0]);
    const halves = piecesOf([0, 8], [0, 4, 8]);
    expect(followed(Array(LONGEST).fill(0), halves)).toHaveLength(LONGEST);
  });

  it("sabe si cambió el orden, o solo por dónde se corta", () => {
    expect(reorders(all, { parts, order: [0, 1, 2, 3] }, BARS)).toBe(false);
    expect(reorders(all, { parts, order: [0, 1, 2] }, BARS)).toBe(true);
    const { parts: halves, order } = cut(at(6));
    expect(reorders(all, { parts: halves, order }, BARS)).toBe(false);
    expect(reorders(all, { parts: halves, order: order.slice(1) }, BARS)).toBe(true);
  });
});

describe("lo guardado", () => {
  const song = demoSong("full");
  const usual = recorded(song);
  const own: Arrangements = { ...usual, others: [] };
  const store = new Map<string, string>();
  const key = `arreglo ${song.title}`;
  beforeEach(() => {
    store.clear();
    vi.stubGlobal("localStorage", {
      getItem: (name: string) => store.get(name) ?? null,
      setItem: (name: string, value: string) => store.set(name, value),
      removeItem: (name: string) => store.delete(name),
    });
  });
  /** Las mismas partes, con el cambio que se pida en una. */
  const changed = (index: number, news: Partial<Part>) =>
    usual.parts.map((part, at) => (at === index ? { ...part, ...news } : part));

  it("vuelve igual, y es de cada canción", () => {
    const parts = changed(1, { name: "Estrofa", early: 1 });
    const all: Arrangements = {
      ...{ parts, order: [1, "pad", 2, 2, "click", "both"] },
      others: [{ id: "a", name: "Corto", order: [1, "both"], setlist: "s1" }],
    };
    expect(saveArrangements(song, all)).toBe(true);
    expect(savedArrangements(song)).toEqual(all);
    const other = { ...song, id: "Otra" };
    expect(savedArrangements(other)).toEqual(own);
    saveArrangements(song, { ...own, others: all.others });
    expect(savedArrangements(song)).toEqual({ ...own, others: all.others });
    saveArrangements(song, own);
    expect(store.has(key)).toBe(false);
  });

  it("avisa si el equipo no pudo guardarlo", () => {
    vi.stubGlobal("localStorage", {
      getItem: () => null,
      setItem: () => {
        throw new DOMException("lleno", "QuotaExceededError");
      },
      removeItem: () => {},
    });
    expect(saveArrangements(song, { ...own, order: [2, 1] })).toBe(false);
  });

  it("lo que quedó a medias vuelve al mismo orden, sin pisar lo guardado", () => {
    const [done, half] = [
      { ...own, order: [0, 1, 2] },
      { parts: usual.parts, order: [2, 1] },
    ];
    expect(unfinished(song)).toBeNull();
    saveArrangements(song, done);
    // El borrador trae además qué estaba elegido: eso no se guarda.
    keepUnfinished(song, { ...half, chosen: 1, bar: 20 } as Arrangement);
    expect(unfinished(song)).toEqual(half);
    expect(unfinished(song, "a")).toBeNull();
    expect(savedArrangements(song)).toEqual(done);
    expect(unfinished({ ...song, id: "Otra" })).toBeNull();
    keepUnfinished(song, half, "a");
    expect([unfinished(song), unfinished(song, "a")]).toEqual([null, half]);
    keepUnfinished(song, null);
    expect(unfinished(song, "a")).toBeNull();
  });

  it("si no sirve, es como se grabó", () => {
    const good: Arrangement = { parts: usual.parts, order: [0, 1] };
    const broken: unknown[] = [
      7,
      [],
      {},
      { ...good, order: [] },
      { ...good, order: [0, 99] },
      { ...good, order: [1.5] },
      { ...good, order: ["1"] },
      { ...good, order: [0, "bongó"] },
      { ...good, order: [{ part: 99, scene: {} }] },
      { ...good, order: [{ part: 1 }] },
      { ...good, order: [{ part: 1, scene: { tracks: { bass: 9 } } }] },
      { ...good, order: [{ part: 1, scene: { tracks: { bass: null } } }] },
      { ...good, order: [{ part: 1, scene: { tracks: [0] } }] },
      { ...good, order: [{ part: 1, scene: { pad: "sí" } }] },
      { ...good, order: [{ part: 1, scene: { over: -1 } }] },
      { ...good, order: [{ part: 1, less: "2" }] },
      { ...good, order: Array(LONGEST + 1).fill(1) },
      { ...good, parts: [] },
      { ...good, parts: usual.parts.slice(1) },
      { ...good, parts: [null, null] },
      { ...good, parts: [...usual.parts].reverse() },
      { ...good, parts: changed(3, { bar: 50 }) },
      { ...good, parts: changed(3, { bar: 2 }) },
      { ...good, parts: changed(3, { name: "" }) },
      { ...good, parts: changed(3, { name: "x".repeat(99) }) },
      { ...good, parts: changed(3, { early: 9 }) },
      { ...good, parts: changed(3, { early: -1 }) },
    ];
    for (const saved of broken) {
      store.set(key, JSON.stringify(saved));
      expect(savedArrangements(song), JSON.stringify(saved)).toEqual(own);
    }
    store.set(key, "no es json");
    expect(savedArrangements(song)).toEqual(own);
    // Lo de una versión anterior, que tenía un solo orden.
    store.set(key, JSON.stringify(good));
    expect(savedArrangements(song)).toEqual({ ...good, others: [] });
  });

  it("de los que tienen nombre quedan los que sirven", () => {
    const good = { id: "a", name: "Corto", order: [0] };
    const others = [
      ...[
        null,
        7,
        {},
        { ...good, id: 3 },
        { ...good, name: "" },
        { ...good, name: "x".repeat(99) },
      ],
      ...[{ ...good, order: [] }, { ...good, order: [99] }, good],
    ];
    store.set(key, JSON.stringify({ ...usual, others }));
    expect(savedArrangements(song)).toEqual({ ...own, others: [good] });
    store.set(key, JSON.stringify({ ...usual, others: "nada" }));
    expect(savedArrangements(song)).toEqual(own);
  });
});
