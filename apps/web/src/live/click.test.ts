import { beforeEach, describe, expect, it, vi } from "vitest";
import { forgetClick, PLAIN, patterns, sameMarking, saveClick, savedClick, swells } from "./click";

const store = new Map<string, string>();
vi.stubGlobal("localStorage", {
  getItem: (key: string) => store.get(key) ?? null,
  setItem: (key: string, value: string) => store.set(key, value),
  removeItem: (key: string) => store.delete(key),
});
beforeEach(() => store.clear());

const meter = (beatsPerBar: number, beatUnit: number, id = "una") => ({
  id,
  beatsPerBar,
  beatUnit,
});
const song = meter(4, 4);
const shapes = (beatsPerBar: number, beatUnit: number) =>
  patterns(meter(beatsPerBar, beatUnit)).map(({ every, split }) => `${every}/${split}`);

describe("qué golpes puede marcar", () => {
  it("depende del compás, y siempre se pueden marcar todos", () => {
    expect(shapes(4, 4)).toEqual(["2/1", "1/1", "1/2", "1/3", "1/4"]);
    // En un 3/4 uno de cada dos caería cada vez en otro lado.
    expect(shapes(3, 4)).toEqual(["1/1", "1/2", "1/3", "1/4"]);
    for (const beats of [6, 9, 12]) expect(shapes(beats, 8)).toEqual(["3/1", "1/1", "1/2"]);
  });

  it("los nombres no se repiten: con ellos se elige", () => {
    for (const [beats, unit] of [
      [4, 4],
      [6, 8],
      [2, 2],
      [5, 8],
    ] as const) {
      const names = patterns(meter(beats, unit)).map(({ name }) => name);
      expect(new Set(names).size).toBe(names.length);
    }
  });
});

describe("lo que se guarda", () => {
  it("sin haber elegido nada, es el de siempre", () => {
    expect(savedClick(song)).toEqual(PLAIN);
  });

  it("el sonido y la cuenta valen para todas, y los golpes solo para esa canción", () => {
    const entering = { count: 2, swell: true, spoken: false } as const;
    const mine = { sound: "wood", accent: false, every: 1, split: 2, ...entering } as const;
    saveClick(song, mine);
    expect(savedClick(song)).toEqual(mine);
    expect(savedClick(meter(6, 8, "otra"))).toEqual({ ...mine, split: 1 });
    // Volver a lo de siempre no deja nada guardado de más.
    saveClick(song, { ...mine, split: 1 });
    expect([...store.keys()]).toEqual(["click"]);
  });

  it("sin cuenta no hay debajo de qué subir, y al volver a contar sube de nuevo", () => {
    const mine = { ...PLAIN, swell: true };
    expect([swells(PLAIN), swells(mine), swells({ ...mine, count: 0 })]).toEqual([
      false,
      true,
      false,
    ]);
    saveClick(song, { ...mine, count: 0 });
    expect(savedClick(song).swell).toBe(true);
  });

  it("si le cambian el compás a la canción, lo que no sirve más se olvida", () => {
    saveClick(song, { ...PLAIN, every: 2 });
    expect(savedClick(song).every).toBe(2);
    expect(savedClick(meter(3, 4)).every).toBe(1);
  });

  it("al borrar la canción no queda nada de ella", () => {
    saveClick(song, { ...PLAIN, split: 4 });
    forgetClick(song.id);
    expect(savedClick(song)).toEqual(PLAIN);
  });

  it("lo que no se entiende no rompe nada", () => {
    for (const broken of ["", "[]", "7", '{"sound":"gato","count":9,"accent":3}', "{no"]) {
      store.set("click", broken);
      store.set("click una", broken);
      expect(savedClick(song)).toEqual(PLAIN);
    }
  });
});

it("cambiar la cuenta no cambia cómo suena", () => {
  expect(sameMarking(PLAIN, { ...PLAIN, count: 2 } as typeof PLAIN)).toBe(true);
  for (const change of [
    { sound: "wood" },
    { accent: false },
    { every: 2 },
    { split: 3 },
  ] as const) {
    expect(sameMarking(PLAIN, { ...PLAIN, ...change })).toBe(false);
  }
});
