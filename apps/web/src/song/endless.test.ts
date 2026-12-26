import { describe, expect, it } from "vitest";
import { type Arrangement, arrange, type Item, type Part, recorded, turn } from "./arrangement";
import { demoSong, lasting, type Song } from "./demo";
import { padded, passing } from "./endless";

const song = demoSong("full");
const { parts } = recorded(song);
const BEAT = 31_500;
const BAR = BEAT * 4;
const [INTRO, VERSE, CHORUS, ENDING] = [0, 1, 2, 7];
const start = (part: number) => song.sections[part]?.start as number;
const inOrder = (...order: Item[]) => arrange(song, { parts, order });
/** Los compases que dan vueltas. */
const LOOP = 4 * BAR;

describe("una parte sin final", () => {
  it("va entre dos grabadas: el final de la primera se apaga en un compás y después da vueltas", () => {
    const { sections, timeline } = inOrder(INTRO, "click", VERSE);
    expect(sections.map(({ name, kind }) => [name, kind])).toEqual([
      ["Intro", "intro"],
      ["Click", "endless"],
      ["Verso 1", "verse"],
    ]);
    expect(sections.map(({ start, end }) => [start / BAR, end / BAR])).toEqual([
      [0, 4],
      [4, 10],
      [10, 18],
    ]);
    expect(timeline.sections[1]).toEqual({
      start: 4 * BAR,
      early: 0,
      again: 5 * BAR,
      until: 5 * BAR + LOOP,
      hold: true,
      quiet: false,
      turns: true,
    });
    expect(timeline.fades).toEqual([{ from: 4 * BAR, to: 5 * BAR }]);
    // Lo que se lee de antes de que empiecen los archivos es silencio.
    expect(timeline.cuts).toEqual([
      { at: 0, from: 0 },
      { at: 5 * BAR, from: -6 * BAR },
      { at: 10 * BAR, from: start(VERSE) },
    ]);
  });

  it("el click sigue parejo antes, durante y después", () => {
    const { timeline } = inOrder(INTRO, "both", VERSE);
    expect(timeline.beats).toEqual(
      Array.from({ length: 18 * 4 }, (_, n) => ({ frame: n * BEAT, downbeat: n % 4 === 0 })),
    );
  });

  it("solo la del pad va sin click", () => {
    const { timeline, sections } = inOrder("click", "pad", "both", VERSE);
    expect(timeline.sections.map(({ quiet }) => quiet)).toEqual([
      false,
      true,
      false,
      undefined,
      undefined,
    ]);
    expect(sections.map(padded)).toEqual([false, true, true, false]);
  });

  it("al principio, o atrás de otra igual, no hay nada que apagar", () => {
    const { sections, timeline } = inOrder("pad", "click", VERSE);
    expect(sections.map(({ start }) => start / BAR)).toEqual([0, 5, 10]);
    expect(timeline.fades).toEqual([]);
    expect(timeline.sections.map(({ start, again }) => (again ?? start) - start)).toEqual([
      0, 0, 0, 0,
    ]);
  });

  it("lo que se adelanta de la que sigue tiene su lugar afuera de las vueltas", () => {
    for (const [beats, next] of [
      [2, 10],
      [4, 11],
    ] as const) {
      const early = parts.map(
        (part, at): Part => (at === CHORUS ? { ...part, early: beats } : part),
      );
      const { sections, timeline } = arrange(song, { parts: early, order: [INTRO, "pad", CHORUS] });
      expect(sections.map(({ start }) => start / BAR)).toEqual([0, 4, next]);
      expect(timeline.sections[1]).toMatchObject({ again: 5 * BAR, until: 9 * BAR });
      expect(timeline.sections[2]?.early).toBe(beats * BEAT);
      // Se une bastante después de donde da la vuelta.
      const at = next * BAR - beats * BEAT;
      expect(timeline.cuts.at(-1)).toEqual({ at, from: start(CHORUS) - beats * BEAT });
      expect(at - 9 * BAR).toBeGreaterThanOrEqual(2 * BEAT);
    }
  });

  it("después del final grabado se lo deja sonar entero, como es", () => {
    // El himno deja sonar el último acorde un compás.
    const { timeline } = inOrder(CHORUS, ENDING, "pad");
    expect(timeline.fades).toEqual([]);
    expect(timeline.sections[2]).toMatchObject({ start: 10 * BAR, again: 11 * BAR });
    // Y si terminara de apagarse mucho después, no se lo espera más de cuatro.
    const long: Song = {
      ...song,
      timeline: { ...song.timeline, length: 60 * BAR, fadeFrom: 60 * BAR },
    };
    const waited = arrange(long, { parts, order: [ENDING, "pad"] }).timeline;
    expect(waited.sections[1]).toMatchObject({ start: 2 * BAR, again: 6 * BAR });
    expect(waited.fades).toEqual([{ from: 5 * BAR, to: 6 * BAR }]);
  });

  it("va al tempo de la que viene de sonar, o de la que sigue si es la primera", () => {
    // Un verso que se va frenando, y después un coro más rápido.
    const frames = [0, 100, 200, 300, 400, 510, 620, 730, 850, 930, 1010, 1090];
    const beats = frames.map((frame, n) => ({ frame, downbeat: n % 4 === 0 }));
    const uneven: Song = {
      ...song,
      sections: song.sections.slice(1, 3).map((section, n) => ({
        ...section,
        start: [0, 850][n] as number,
        end: [850, 1170][n] as number,
        bars: [2, 1][n] as number,
      })),
      timeline: { ...song.timeline, beats, length: 1170, fadeFrom: 1170 },
    };
    const bars = (order: Item[]) => {
      const { sections, timeline } = arrange(uneven, { ...recorded(uneven), order });
      const at = order.indexOf("click");
      const { start, end } = sections[at] as { start: number; end: number };
      const inside = timeline.beats.filter(({ frame }) => frame >= start && frame < end);
      return inside.slice(0, 5).map(({ frame }) => frame - start);
    };
    expect(bars([0, "click"])).toEqual([0, 110, 220, 330, 450]);
    expect(bars([1, "click", 0])).toEqual([0, 80, 160, 240, 320]);
    expect(bars(["click", 1])).toEqual([0, 80, 160, 240, 320]);
    // De dos seguidas, la segunda sigue con lo mismo.
    expect(bars([0, "pad", "click", 1])).toEqual([0, 110, 220, 330, 450]);
  });

  it("no cuenta en lo que dura la canción, ni en cuántas veces va una parte", () => {
    const { sections, timeline } = inOrder(INTRO, "click", "click", INTRO);
    expect(lasting({ sections, timeline })).toBeCloseTo((8 * BAR) / 44_100, 6);
    expect(sections.map((_, index) => turn(sections, index))).toEqual([null, null, null, null]);
  });

  it("puede ser lo único que haya", () => {
    const alone: Arrangement = { parts, order: ["both"] };
    const { sections, timeline } = arrange(song, alone);
    expect(sections).toHaveLength(1);
    expect(timeline.sections[0]).toMatchObject({ start: 0, again: 0, until: LOOP, hold: true });
    expect(timeline.beats).toHaveLength(20);
  });
});

describe("escuchar de corrido cómo queda", () => {
  it("es la misma canción, sin quedarse en ninguna parte", () => {
    const built = inOrder(INTRO, "click", VERSE, "pad");
    const heard = passing(built);
    expect(heard.timeline.sections.some(({ hold }) => hold)).toBe(false);
    expect(heard.sections).toBe(built.sections);
    expect(built.timeline.sections.filter(({ hold }) => hold)).toHaveLength(2);
  });

  it("si no hay ninguna, no cambia nada", () => {
    const built = inOrder(VERSE, INTRO);
    expect(passing(built)).toBe(built);
  });
});
