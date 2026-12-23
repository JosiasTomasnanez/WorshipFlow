import { describe, expect, it } from "vitest";
import type { Tempo } from "./grid";
import type { GuideAnalysis } from "./heard";
import { announcedBar, announcements, partsByEar, partsByVoice } from "./suggest";

/** Un golpe por segundo: es más fácil de contar. */
const tempo: Tempo = { start: 0, bpm: 60, beatsPerBar: 4, beatUnit: 4, bars: 40 };
const span = { first: 2, bars: 24, pickup: 0 };

/** Lo que encuentra LibreTracks: cada palabra que tiene silencio alrededor. */
const guide = (...words: [start: number, end: number, group: number][]): GuideAnalysis => ({
  announcements: words.map(([startSeconds, endSeconds, group]) => ({
    startSeconds,
    endSeconds,
    group,
  })),
});
const [INTRO, TWO, THREE, FOUR, CHORUS] = [0, 1, 2, 3, 4];
const counted = (start: number, name: number): [number, number, number][] => [
  [start, start + 0.5, name],
  [start + 1, start + 1.4, TWO],
  [start + 2, start + 2.4, THREE],
  [start + 3, start + 3.4, FOUR],
];

describe("las partes que anuncia la voz guía", () => {
  it("empiezan en el compás que sigue al anuncio", () => {
    // «Intro, dos, tres, cuatro», y después dos veces «Coro» con su cuenta.
    const heard = guide(...counted(4, INTRO), ...counted(36, CHORUS), ...counted(68, CHORUS));
    const spoken = announcements(heard, [tempo]);
    expect(spoken.map(({ said }) => said.length)).toEqual([1, 2]);
    expect(spoken[1]?.said[0]).toEqual({ start: 36, end: 39.4 });

    const parts = partsByVoice(spoken, [tempo], span);
    expect(parts.map(({ bar, name }) => [bar, name])).toEqual([
      [0, "Parte A"],
      [8, "Parte B"],
      [16, "Parte B"],
    ]);
    const [first, second] = spoken as [(typeof spoken)[0], (typeof spoken)[0]];
    const called = [
      { ...first, name: "Intro" },
      { ...second, name: "Coro" },
    ];
    expect(partsByVoice(called, [tempo], span).map(({ name, kind }) => [name, kind])).toEqual([
      ["Intro", "intro"],
      ["Coro", "chorus"],
      ["Coro", "chorus"],
    ]);
    // «Todos juntos» no es una parte.
    expect(partsByVoice([{ ...first, name: "" }, called[1] as never], [tempo], span)[0]?.name).toBe(
      "Intro",
    );
  });

  it("aunque la última palabra se pase, o se diga todo desde el uno", () => {
    expect(announcedBar([tempo], { start: 5, end: 7.9 })).toBe(2);
    expect(announcedBar([tempo], { start: 5, end: 8.4 })).toBe(2);
    // Dicho justo en el uno, y cortito: es para el compás que viene.
    expect(announcedBar([tempo], { start: 8, end: 8.4 })).toBe(3);
    expect(announcedBar([tempo], { start: 6, end: 6.5 })).toBe(2);
  });

  it("lo que queda antes de empezar es la primera parte, y lo de después no cuenta", () => {
    const early = announcements(guide([0, 0.5, INTRO], [200, 200.5, CHORUS]), [tempo]);
    expect(partsByVoice(early, [tempo], span)).toEqual([
      { bar: 0, name: "Parte A", kind: "interlude", early: 0 },
    ]);
  });
});

describe("las partes por los instrumentos que entran y salen", () => {
  const stem = (...pieces: [bars: number, level: number][]) =>
    pieces.flatMap(([bars, level]) => Array<number>(bars).fill(level));

  it("se cortan donde cambia la banda", () => {
    const levels = [
      stem([4, -60], [8, -9], [8, 0], [4, -60]),
      stem([12, -60], [8, 0], [4, -60]),
      stem([4, -6], [8, -3], [8, 0], [4, -4]),
    ];
    expect(partsByEar(levels, 24).map(({ bar }) => bar)).toEqual([0, 4, 12, 20]);
    expect(partsByEar(levels, 24)[1]).toEqual({
      bar: 4,
      name: "Parte 2",
      kind: "interlude",
      early: 0,
    });
  });

  it("si toca siempre lo mismo, es una sola", () => {
    const wavering = Array.from({ length: 32 }, (_, bar) => -2 + Math.sin(bar));
    expect(partsByEar([wavering], 32)).toHaveLength(1);
    expect(partsByEar([], 32)).toHaveLength(1);
  });
});
