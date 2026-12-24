import { beforeEach, describe, expect, it, vi } from "vitest";
import { between, type Entry, planned } from "./setlist";
import { keepPlace, placeIn } from "./setlists";

const store = new Map<string, string>();
vi.stubGlobal("localStorage", {
  getItem: (key: string) => store.get(key) ?? null,
  setItem: (key: string, value: string) => store.set(key, value),
  removeItem: (key: string) => store.delete(key),
});
beforeEach(() => store.clear());

const HOUR = 3_600_000;
const NOON = Date.UTC(2026, 11, 27, 15);
const pad = { what: "pad", key: "G", tempo: 72, beatsPerBar: 4, beatUnit: 4 } as const;
const entries: Entry[] = [planned("a", ""), between("Oración", pad), planned("b", "")];
const list = { id: "hoy", entries };

describe("por dónde iban", () => {
  it("si se cierra la app en el medio, se vuelve a la misma", () => {
    keepPlace(list, 1, NOON);
    expect(placeIn(list, NOON + HOUR)).toBe(1);
    // Aunque la hayan movido de lugar mientras tanto.
    expect(placeIn({ ...list, entries: entries.toReversed() }, NOON + HOUR)).toBe(1);
    expect(placeIn({ ...list, entries: [entries[1] as Entry] }, NOON + HOUR)).toBe(0);
  });

  it("en la reunión de la noche se empieza de nuevo", () => {
    keepPlace(list, 1, NOON);
    expect(placeIn(list, NOON + 7 * HOUR)).toBe(0);
  });

  it("si ya se tocó todo, o si la sacaron, también", () => {
    keepPlace(list, 2, NOON);
    // La última puede ser para después de la prédica: mientras no la toquen, se la espera.
    expect(placeIn(list, NOON + HOUR)).toBe(2);
    keepPlace(list, 0, NOON);
    expect(placeIn(list, NOON)).toBe(0);
    keepPlace(list, 1, NOON);
    expect(placeIn({ ...list, entries: [entries[0] as Entry] }, NOON)).toBe(0);
  });

  it("cada repertorio tiene el suyo, y lo que no se entiende no molesta", () => {
    keepPlace(list, 1, NOON);
    expect(placeIn({ ...list, id: "otro" }, NOON)).toBe(0);
    store.set("vivo hoy", "roto");
    expect(placeIn(list, NOON)).toBe(0);
  });
});
