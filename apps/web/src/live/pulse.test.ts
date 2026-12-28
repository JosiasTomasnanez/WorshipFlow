import { describe, expect, it } from "vitest";
import type { Status } from "../audio/protocol";
import { arrange, recorded } from "../song/arrangement";
import type { Tempo } from "../song/grid";
import { drawing, type Recording, toSong } from "../song/recording";
import { look, QUIET } from "./look";
import { barAt, barStart, beatAt, beatFrames } from "./pulse";

const RATE = 48_000;
const steady: Tempo = { start: 0, bpm: 120, beatsPerBar: 4, beatUnit: 4, bars: 4 };

/** Una canción cargada, con una parte que empieza en cada uno de esos compases. */
const own = (tempo: readonly Tempo[], bars: number, ...parts: number[]) =>
  toSong({
    id: "a",
    added: 0,
    title: "Prueba",
    credits: "",
    key: "D",
    otherKey: null,
    sampleRate: RATE,
    sound: { start: 0, end: 1, fades: 1 },
    tracks: [],
    left: [],
    tempo,
    tempoSource: "click",
    first: 0,
    bars,
    pickup: 0,
    parts: parts.map((bar) => ({ bar, name: `Parte ${bar}`, kind: "verse", early: 0 })),
    partsSource: "hand",
    order: null,
    lines: [],
    chords: [],
    wave: drawing([], [], tempo, { first: 0, bars, pickup: 0 }),
    spoken: [],
  } satisfies Recording);

const playing: Status = {
  phase: "playing",
  position: 0,
  entry: 0,
  ready: true,
  pending: null,
  queued: null,
  looping: null,
  ending: false,
  lowered: false,
  dropouts: 0,
  time: 0,
};

describe("el pulso, cuando la canción no va siempre igual", () => {
  // Dos compases a 120, uno de dos golpes, y sigue más lenta.
  const song = own(
    [
      { ...steady, bars: 2 },
      { ...steady, start: 4, beatsPerBar: 2, bars: 1 },
      { ...steady, start: 5, bpm: 60, bars: 3 },
    ],
    6,
    0,
    2,
  );
  const second = song.sections[1] as (typeof song.sections)[0];

  it("dice en qué compás y en qué golpe se está", () => {
    const at = (seconds: number) => [
      barAt(song, second, seconds * RATE),
      beatAt(song, seconds * RATE),
    ];
    // La segunda parte empieza con el compás corto.
    expect(second.start).toBe(4 * RATE);
    expect([4, 4.5, 5, 6, 9].map(at)).toEqual([
      [0, 0],
      [0, 1],
      [1, 0],
      [1, 1],
      [2, 0],
    ]);
    // Después del último golpe marcado, el pulso sigue igual.
    expect([17, 18, 20.5].map((seconds) => beatAt(song, seconds * RATE))).toEqual([0, 1, 3]);
  });

  it("vuelve al principio de un compás, y sabe cuánto dura ahí un golpe", () => {
    expect([0, 1, 2].map((bar) => barStart(song, second, bar) / RATE)).toEqual([4, 5, 9]);
    expect(beatFrames(song, 0)).toBe(RATE / 2);
    expect(beatFrames(song, 5 * RATE)).toBe(RATE);
  });

  it("la cuenta va al tempo de la parte por la que se entra", () => {
    const entry = barStart(song, second, 1);
    const counting = { ...playing, phase: "countIn", entry } as const;
    const views = [4, 3, 2, 1].map((seconds) => {
      const position = entry - seconds * RATE + 5;
      return look(song, { ...counting, position }, position, QUIET);
    });
    expect(views.map(({ countdown, beat }) => [countdown, beat])).toEqual([
      [4, 0],
      [3, 1],
      [2, 2],
      [1, 3],
    ]);
  });

  it("también con las partes en otro orden", () => {
    const { parts } = recorded(song);
    const turned = arrange(song, { parts, order: [1, 0] });
    const [slow, fast] = turned.sections as [typeof second, typeof second];
    expect([slow.start, fast.start]).toEqual([0, 13 * RATE]);
    expect(barAt(turned, slow, 5.5 * RATE)).toBe(2);
    expect(beatFrames(turned, fast.start)).toBe(RATE / 2);
    expect(barAt(turned, fast, 15 * RATE)).toBe(1);
  });
});

describe("en 6/8", () => {
  it("se cuenta de a seis", () => {
    const song = own([{ ...steady, bpm: 90, beatsPerBar: 6, beatUnit: 8 }], 4, 0);
    // El tempo se nombra como se lo marca con el pie: de a tres corcheas.
    expect([song.tempo, song.beatsPerBar, song.beatUnit]).toEqual([60, 6, 8]);
    const at = (position: number) => look(song, { ...playing, position }, position, QUIET);
    expect(at(2 * RATE + 100)).toMatchObject({ bar: 1, beat: 0 });
    expect(at(3 * RATE + 100)).toMatchObject({ bar: 1, beat: 3 });
  });
});
