import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { demoSong, type Song } from "../song/demo";
import { capoFor, fingered, hasChords, keepCapo } from "./capo";

const song = demoSong("short");
const written = (song: Song) => [
  song.key,
  ...song.sections.flatMap(({ lines, chords }) => [
    ...lines.flatMap((line) => line.text.match(/\[[^\]]+\]/g) ?? []),
    ...chords.flatMap((bar) => bar.split(" ")),
  ]),
];

beforeEach(() => {
  const kept = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => kept.get(key) ?? null,
    setItem: (key: string, value: string) => kept.set(key, value),
    removeItem: (key: string) => kept.delete(key),
  });
});
afterEach(() => vi.unstubAllGlobals());

describe("la cejilla", () => {
  it("escribe los acordes como se los toca, y el tono sigue siendo el que suena", () => {
    expect(song.key).toBe("D");
    const [key, ...real] = written(song);
    const [same, ...shapes] = written(fingered(song, 2));
    expect([key, same]).toEqual(["D", "D"]);
    // Con la cejilla en el segundo traste, un D se toca con la forma de C.
    expect(real).toContain("[D]");
    expect(shapes).toContain("[C]");
    expect(shapes).not.toContain("[D]");
    expect([real.includes("A"), shapes.includes("G")]).toEqual([true, true]);
    expect(shapes).toHaveLength(real.length);
    expect(fingered(song, 0)).toBe(song);
  });

  it("queda guardada para esa canción", () => {
    expect(capoFor(song)).toBe(0);
    keepCapo(song, 3);
    expect(capoFor(song)).toBe(3);
    expect(capoFor({ ...song, id: "otra" })).toBe(0);
    keepCapo(song, 0);
    expect(capoFor(song)).toBe(0);
  });

  it("si lo guardado no sirve, va sin cejilla", () => {
    for (const odd of ['"dos"', "99", "-1", "1.5", "{"]) {
      localStorage.setItem(`cejilla ${song.id}`, odd);
      expect(capoFor(song)).toBe(0);
    }
  });

  it("solo hace falta si hay acordes", () => {
    expect(hasChords(song)).toBe(true);
    const bare = song.sections.map((section) => ({
      ...section,
      chords: [],
      lines: section.lines.map((line) => ({ ...line, text: "sin nada" })),
    }));
    expect(hasChords({ ...song, sections: bare })).toBe(false);
  });
});
