import { describe, expect, it } from "vitest";
import { arrange, recorded } from "./arrangement";
import { scaled, type Tempo, trim, turned } from "./grid";
import {
  arrangementsOf,
  drawing,
  named,
  POINTS,
  pack,
  type Recording,
  retimed,
  retracked,
  soundOf,
  startOf,
  type Track,
  toSong,
  WAVE,
} from "./recording";
import { type Bounds, boundsOf, foundBounds, leftOut, reach, trimmed } from "./trim";

const RATE = 48_000;
/** Dos segundos por compás. Los archivos traen dos compases de cuenta antes de la banda. */
const tempo: Tempo = { start: 0.5, bpm: 120, beatsPerBar: 4, beatUnit: 4, bars: 14 };

const track = (id: string, kind: string): Track => ({
  ...{ id, kind, on: true, file: `${id}.flac`, name: id, damaged: false },
});
const tracks = [track("bombo", "drums"), track("piano", "keys")];
const outline = (from: number, to: number) =>
  pack(
    Float32Array.from({ length: 40 * POINTS }, (_, point) => {
      const time = (point + 0.5) / POINTS;
      return time >= from && time < to ? 0.4 : 0;
    }),
  );
/** Entra un golpe antes, y va del compás 2 al 13. */
const outlines = [outline(8.5, 28.5), outline(4, 28.5)];

const PARTS = [
  { bar: 0, name: "Intro", kind: "intro", early: 0 },
  { bar: 2, name: "Verso", kind: "verse", early: 1 },
  { bar: 6, name: "Coro", kind: "chorus", early: 0 },
  { bar: 10, name: "Final", kind: "ending", early: 0 },
] as const;

const recording = (news: Partial<Recording> = {}): Recording => {
  const sound = soundOf(tracks, outlines);
  const span = trim([tempo], sound.start, sound.end);
  return {
    ...{ id: "abc", added: 0, title: "Prueba", credits: "", key: "D", otherKey: null },
    ...{ sampleRate: RATE, sound, tracks, left: [], tempo: [tempo], tempoSource: "click" },
    ...span,
    ...{ parts: PARTS, partsSource: "hand", order: null, spoken: [] },
    lines: [2, 4, 6, 8, 10].map((bar) => ({ text: `compás ${bar}`, bar })),
    chords: Array.from({ length: span.bars }, (_, bar) => `C${bar}`),
    wave: drawing(tracks, outlines, [tempo], span),
    ...news,
  };
};
const cut = (own: Recording, bounds: Partial<Bounds>, slowly = false): Recording => ({
  ...own,
  ...trimmed(own, { ...boundsOf(own), ...bounds }, slowly, outlines),
});
const parts = (own: Recording) => own.parts.map(({ bar, name }) => [bar, name]);

describe("recortar una canción", () => {
  it("parte de lo que encontró la app", () => {
    const own = recording();
    expect([own.first, own.bars, own.pickup]).toEqual([2, 12, 1]);
    expect(boundsOf(own)).toEqual({ from: 2, to: 14 });
    expect(foundBounds(own)).toEqual({ from: 2, to: 14 });
    // Los archivos empiezan medio segundo antes del primer golpe del click.
    expect(reach(own)).toEqual({ from: -1, to: 14 });
    // Sin elegir nada queda igual.
    const { wave, ...same } = cut(own, {});
    expect(same).toMatchObject({ first: 2, bars: 12, pickup: 1, parts: PARTS, order: null });
    expect(wave).toEqual(own.wave);
  });

  it("desde más adelante, lo de antes se va y lo demás no se mueve en la música", () => {
    const own = recording();
    // En el tercer compás del verso.
    const later = cut(own, { from: 6 });
    expect([later.first, later.bars, later.pickup]).toEqual([6, 8, 0]);
    expect(parts(later)).toEqual([
      [0, "Verso"],
      [2, "Coro"],
      [6, "Final"],
    ]);
    expect(startOf(later, 2)).toBe(startOf(own, 6));
    expect(later.lines).toEqual([
      { text: "compás 4", bar: 0 },
      { text: "compás 6", bar: 2 },
      { text: "compás 8", bar: 4 },
      { text: "compás 10", bar: 6 },
    ]);
    expect(later.chords).toEqual(["C4", "C5", "C6", "C7", "C8", "C9", "C10", "C11"]);
    expect(later.wave).toHaveLength(8 * WAVE);
    expect(leftOut(own, boundsOf(later)).map(({ name }) => name)).toEqual(["Intro"]);

    // El verso entraba un golpe antes, pero de lo que se cortó no suena nada.
    const { timeline, sections } = toSong(later);
    expect(timeline.cuts).toEqual([{ at: 0, from: 12.5 * RATE }]);
    expect(timeline.sections[0]).toEqual({ start: 0, early: 0 });
    expect(sections.map(({ name, bars }) => [name, bars])).toEqual([
      ["Verso", 2],
      ["Coro", 4],
      ["Final", 2],
    ]);
  });

  it("desde más atrás, la primera parte empieza antes", () => {
    const longer = cut(recording(), { from: 0 });
    expect([longer.first, longer.bars, longer.pickup]).toEqual([0, 14, 0]);
    expect(parts(longer)[0]).toEqual([0, "Intro"]);
    expect(parts(longer)[1]).toEqual([4, "Verso"]);
    expect(longer.chords.slice(0, 3)).toEqual(["", "", "C0"]);
    expect(toSong(longer).timeline.cuts).toEqual([{ at: 0, from: 0.5 * RATE }]);
  });

  it("al volver a donde la app la había encontrado, vuelve también el envión", () => {
    const back = cut(cut(recording(), { from: 5 }), { from: 2 });
    expect([back.first, back.pickup]).toEqual([2, 1]);
    expect(back.ends).toEqual({ start: undefined, end: undefined, slowly: false });
  });

  it("los órdenes quedan sin las partes que se fueron", () => {
    const others = [
      { id: "a", name: "Corto", order: [0, 2, "pad"] as const },
      { id: "b", name: "Solo el final", order: ["click", 3] as const },
    ];
    const own = cut(recording({ order: [1, 2, "click", 2, 3, 0], others }), { from: 4, to: 12 });
    expect(own.order).toEqual([0, 1, "click", 1]);
    expect(own.others).toEqual([{ id: "a", name: "Corto", order: [1, "pad"] }]);
    // Si queda como se grabó, o ya no hay nada grabado que tocar, no hace falta.
    expect(cut(recording({ order: [0, 1, 2] }), { to: 12 }).order).toBeNull();
    expect(cut(recording({ order: ["pad", 3] }), { to: 12 }).order).toBeNull();
    expect(cut(recording(), { to: 12 }).order).toBeNull();
  });

  it("siempre queda algo que tocar", () => {
    const own = recording();
    for (const bounds of [
      { from: 13, to: 14 },
      { from: 2, to: 3 },
      { from: -1, to: 0 },
    ]) {
      const short = cut(own, bounds);
      expect([short.first, short.bars, short.parts.length]).toEqual([bounds.from, 1, 1]);
      expect(short.parts[0]?.bar).toBe(0);
      expect(() => arrange(toSong(short), arrangementsOf(short))).not.toThrow();
    }
  });
});

describe("terminar antes que la banda", () => {
  const frames = (seconds: number) => seconds * RATE;

  it("deja sonar el golpe que venía, y se va en un compás", () => {
    const own = recording();
    // El final natural se oye entero.
    const natural = toSong(own).timeline;
    expect([natural.fadeFrom, natural.length]).toEqual([frames(24.5), frames(24.5)]);

    const short = cut(own, { to: 12 });
    const { timeline, sections } = toSong(short);
    const end = sections.at(-1)?.end as number;
    expect(end).toBe(frames(20.5));
    expect([timeline.fadeFrom, timeline.length]).toEqual([end, end + frames(2)]);
    expect(leftOut(own, boundsOf(short)).map(({ name }) => name)).toEqual(["Final"]);
  });

  it("o se apaga de a poco", () => {
    const { timeline } = toSong(cut(recording(), { to: 12 }, true));
    expect([timeline.fadeFrom, timeline.length]).toEqual([frames(20.5), frames(25.5)]);
    // Donde la banda ya terminaba sola no hay nada que apagar.
    const whole = toSong(cut(recording(), { to: 14 }, true)).timeline;
    expect(whole.fadeFrom).toBe(whole.length);
  });

  it("también con otro orden, si termina en la última parte", () => {
    const song = toSong(cut(recording(), { to: 12 }, true));
    const { parts } = recorded(song);
    const ending = (order: readonly number[]) => {
      const { timeline, sections } = arrange(song, { parts, order });
      const end = sections.at(-1)?.end as number;
      return [timeline.fadeFrom - end, timeline.length - end];
    };
    expect(ending([0, 1, 1, 2])).toEqual([0, frames(5)]);
    // Terminar en otra parte es otro final: un golpe.
    expect(ending([0, 2, 1])).toEqual([0, frames(2)]);
  });
});

describe("lo recortado queda en su lugar", () => {
  const seconds = (own: Recording) => [startOf(own, 0), startOf(own, own.bars)];

  it("al corregir el tempo", () => {
    const own = cut(recording(), { from: 4, to: 12 });
    expect(seconds(own)).toEqual([8.5, 24.5]);
    const half = retimed(own, scaled(own.tempo, 0.5), outlines);
    expect([seconds(half), half.bars]).toEqual([[8.5, 24.5], 4]);
    expect(seconds(retimed(half, scaled(half.tempo, 2), outlines))).toEqual([8.5, 24.5]);
    // Con el uno en otro golpe, va al compás más cercano.
    expect(seconds(retimed(own, turned(own.tempo, 1), outlines))).toEqual([9, 25]);
  });

  it("si cae por la mitad de un compás, mejor que sobre", () => {
    const own = cut(recording(), { from: 5, to: 11 });
    expect(seconds(own)).toEqual([10.5, 22.5]);
    expect(seconds(retimed(own, scaled(own.tempo, 0.5), outlines))).toEqual([8.5, 24.5]);
  });

  it("al apagar una pista", () => {
    const own = cut(recording(), { from: 3 });
    const without = own.tracks.map((one) => (one.id === "piano" ? { ...one, kind: "guide" } : one));
    // Sin el piano, la banda entra dos compases después. Pero eligieron empezar acá.
    const later = retracked(own, without, outlines);
    expect([later.sound.start, later.first]).toEqual([8.5, 3]);
  });
});

describe("con las partes que anuncia la voz guía", () => {
  it("la primera es lo último que se había anunciado", () => {
    const said = (start: number) => ({ start, end: start + 1.2 });
    // El coro se anuncia dos veces, y está primero en la lista.
    const spoken = [
      { name: "Coro", said: [said(3), said(19)] },
      { name: "Verso", said: [said(11)] },
    ];
    const own = named(recording({ spoken, partsSource: "voice" }), 0, "Coro");
    expect(parts(own)).toEqual([
      [0, "Coro"],
      [4, "Verso"],
      [8, "Coro"],
    ]);
    const later = cut(own, { from: 7 });
    expect(parts(later)).toEqual([
      [0, "Verso"],
      [3, "Coro"],
    ]);
    // Y sigue así cuando se le pone nombre a otra cosa.
    expect(parts(named(later, 0, "Estribillo"))).toEqual([
      [0, "Verso"],
      [3, "Estribillo"],
    ]);
    // El verso se anunció después que el primer coro, pero antes que este.
    expect(parts(named(cut(own, { from: 11 }), 1, "Estrofa"))).toEqual([[0, "Coro"]]);
  });
});
