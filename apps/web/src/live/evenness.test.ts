import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { demoSong } from "../song/demo";
import { remember } from "../ui/memory";
import { trimFor, USUAL } from "./evenness";
import { evenOut, freshMix, levels, resetLevels, savedMix, saveMix, TRIMS } from "./mix";

const song = demoSong("full");
const at = (trim: number) => levels({ ...freshMix(song), trim }, song.stems.length);
const stem = (kind: string) => song.stems.findIndex((one) => one.kind === kind);

describe("que las canciones suenen parejas", () => {
  beforeEach(() => {
    const kept = new Map<string, string>();
    vi.stubGlobal("localStorage", {
      getItem: (key: string) => kept.get(key) ?? null,
      setItem: (key: string, value: string) => kept.set(key, value),
      removeItem: (key: string) => kept.delete(key),
    });
  });
  afterEach(() => vi.unstubAllGlobals());

  it("la que se grabó fuerte baja, la que se grabó baja sube, y nunca demasiado", () => {
    expect(trimFor(USUAL)).toBe(1);
    // La perilla va al cuadrado: con el doble de fuerza queda en 0,7.
    expect(trimFor(USUAL * 2)).toBe(0.7);
    expect(trimFor(USUAL / 1.44)).toBe(1.2);
    expect(trimFor(1)).toBe(TRIMS.least);
    expect(trimFor(0.001)).toBe(TRIMS.most);
    // No se sabe.
    expect(trimFor(0)).toBe(1);
  });

  it("mueve a toda la banda junta, y no lo que oyen los músicos para no perderse", () => {
    const [usual, low] = [at(1), at(0.7)];
    const bass = stem("bass");
    expect((low.stems[bass]?.gain ?? 0) / (usual.stems[bass]?.gain ?? 1)).toBeCloseTo(0.49);
    expect(low.click).toEqual(usual.click);
    expect(low.pad).toEqual(usual.pad);
    expect(low.voice).toEqual(usual.voice);
    expect(low.master).toEqual(usual.master);
  });

  it("es de cada canción, y lo que se acomodó a mano no lo cambia nadie", () => {
    evenOut(song.id, 0.8);
    expect(savedMix(song).trim).toBe(0.8);
    expect(savedMix({ ...song, id: "otra" }).trim).toBe(1);
    saveMix(song, { ...savedMix(song), trim: 1.1 });
    evenOut(song.id, 0.8);
    expect(savedMix(song).trim).toBe(1.1);
    // Volver a los volúmenes originales es de los instrumentos.
    expect(resetLevels(savedMix(song), song).trim).toBe(1.1);
    remember(`mezcla ${song.id}`, { channels: {}, trim: 40 });
    expect(savedMix(song).trim).toBe(1);
  });
});
