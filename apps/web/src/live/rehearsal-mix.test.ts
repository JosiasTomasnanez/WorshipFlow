import { beforeEach, describe, expect, it, vi } from "vitest";
import { STEREO } from "../audio/deck";
import { demoSong } from "../song/demo";
import { type Mine, saveMine } from "../song/rehearsal";
import { change, levels, type Mix, savedMix, saveMix, setClickApart } from "./mix";
import { playable, rehearsalMix, withMine } from "./rehearsal-mix";

const song = demoSong("full");
const only = { ...song, stems: [{ id: "todo", name: "Original", kind: "reference" }] };
const of = (kind: string) =>
  song.stems.flatMap((stem, index) => (stem.kind === kind ? [index] : []));
const gains = (mix: Mix, kind: string) =>
  of(kind).map((stem) => levels(mix, song.stems.length).stems[stem]?.gain);
const NOBODY: Mine = { kinds: [], share: "none" };
const keys = (share: Mine["share"]): Mine => ({ kinds: ["keys"], share });

beforeEach(() => {
  const kept = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => kept.get(key) ?? null,
    setItem: (key: string, value: string) => kept.set(key, value),
    removeItem: (key: string) => kept.delete(key),
  });
});

describe("la mezcla para ensayar", () => {
  it("suena toda la banda de los dos lados, aunque el domingo haya algo callado o aparte", () => {
    const sunday = setClickApart(change(savedMix(song), "keys", { muted: true }), true);
    saveMix(song, change(sunday, "click", { level: 0.4 }));
    const mix = rehearsalMix(song);
    expect(gains(mix, "keys").every((gain) => gain === 1)).toBe(true);
    expect([...mix.groups, ...mix.tracks].every(({ route }) => route === STEREO)).toBe(true);
    // El click, como lo tenga cada uno.
    expect(mix.groups.find(({ id }) => id === "click")?.level).toBe(0.4);
  });

  it("empieza sin lo que toca uno, y no mueve la del domingo", () => {
    saveMine(keys("none"));
    const before = savedMix(song);
    const mix = rehearsalMix(song);
    expect(gains(mix, "keys").every((gain) => gain === 0)).toBe(true);
    expect(gains(mix, "bass")).toEqual([1]);
    expect(savedMix(song)).toEqual(before);
  });

  it("lo que toca uno va callado, bajito, como siempre o solo", () => {
    const mix = rehearsalMix(song);
    const [first] = gains(withMine(mix, NOBODY, keys("low")), "keys");
    expect(first).toBeCloseTo(0.25);
    expect(gains(withMine(mix, NOBODY, keys("all")), "keys")[0]).toBe(1);
    const alone = withMine(mix, NOBODY, keys("alone"));
    expect([gains(alone, "keys")[0], gains(alone, "bass")[0]]).toEqual([1, 0]);
  });

  it("al cambiar de instrumento vuelve el de antes, y lo demás queda donde estaba", () => {
    const quiet = change(rehearsalMix(song), "drums", { level: 0.6 });
    const pianist = withMine(quiet, NOBODY, keys("none"));
    const bassist = withMine(pianist, keys("none"), { kinds: ["bass"], share: "none" });
    expect([gains(bassist, "keys")[0], gains(bassist, "bass")[0]]).toEqual([1, 0]);
    expect(gains(bassist, "drums")[0]).toBeCloseTo(0.36);
  });

  it("solo se elige entre lo que alguien puede tocar", () => {
    const names = playable(rehearsalMix(song)).map(({ id }) => id);
    expect(names).toEqual(["drums", "bass", "guitar", "keys", "strings", "voices"]);
    // Con todo en un solo archivo no hay nada que sacar.
    expect(playable(rehearsalMix({ ...song, stems: [] }))).toEqual([]);
    expect(playable(rehearsalMix(only)).map(({ id }) => id)).toEqual([]);
  });
});
