import { describe, expect, it } from "vitest";
import { demoSong } from "../song/demo";
import { levelOf, rowsOf, sceneWords } from "./scene-panel";

const song = demoSong("full");
const family = (kind: string) => song.stems.flatMap((stem) => (stem.kind === kind ? stem.id : []));
const all = (ids: readonly string[], gain: number) =>
  Object.fromEntries(ids.map((id) => [id, gain]));
const drums = family("drums");

describe("lo que se elige para cada parte", () => {
  it("son las familias de la mezcla, sin lo que orienta a los músicos", () => {
    const rows = rowsOf(song, false);
    expect(rows.map(({ name }) => name)).toContain("Batería");
    expect(rows.map(({ id }) => id)).not.toContain("click");
    expect(rows.map(({ id }) => id)).not.toContain("guide");
    expect(rows.find(({ id }) => id === "drums")?.tracks).toEqual(drums);
    const guided = {
      ...song,
      stems: [...song.stems, { ...song.stems[0], id: "voz", name: "Voz", kind: "guide" }],
    } as typeof song;
    expect(rowsOf(guided, true)).toEqual(rowsOf(song, true));
  });

  it("de una familia repartida se nota que no está toda igual", () => {
    const row = rowsOf(song, false).find(({ id }) => id === "drums");
    if (!row) throw new Error("no hay batería");
    expect(levelOf(row, {})).toBe(1);
    expect(levelOf(row, { tracks: all(drums, 0) })).toBe(0);
    expect(levelOf(row, { tracks: { [drums[0] as string]: 0 } })).toBeNull();
  });

  it("se dice en pocas palabras", () => {
    expect(sceneWords(song, undefined)).toBe("");
    expect(sceneWords(song, { tracks: all(drums, 0), pad: true })).toBe("sin Batería · con pad");
    const [first] = drums as [string];
    const name = song.stems.find(({ id }) => id === first)?.name;
    expect(sceneWords(song, { tracks: { [first]: 0 } })).toBe(`sin ${name}`);
    expect(sceneWords(song, { tracks: { ...all(drums, 0.35), piano: 1.4 }, pad: false })).toBe(
      "menos Batería · más Piano · sin pad",
    );
    expect(sceneWords(song, { guide: "nothing" })).toBe("sin voz guía");
    expect(sceneWords(song, { pad: true, guide: "name" })).toBe("con pad · la voz solo la nombra");
    expect(sceneWords(song, { tracks: all(drums, 0), from: 4, over: 2 })).toBe(
      "sin Batería · desde el compás 5 · de a poco, en 2 compases",
    );
    expect(sceneWords(song, { over: 1 })).toBe("de a poco, en 1 compás");
  });
});
