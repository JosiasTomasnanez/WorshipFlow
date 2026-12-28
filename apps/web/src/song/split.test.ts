import { describe, expect, it } from "vitest";
import { type Outlines, POINTS, pack, type Recording, type Track } from "./recording";
import { type Portion, splitUp, wholeOf } from "./split";

const track = (id: string, kind: string, name = id): Track => ({
  ...{ id, kind, name, on: true, file: `${id}.flac`, damaged: false },
});
const whole = track("1", "other", "Firme");

/** Dos segundos por compás: ocho compases, con la banda desde el segundo. */
const one = (news: Partial<Recording> = {}): Recording => ({
  ...{ id: "uno", added: 0, title: "Firme", credits: "", key: "D", otherKey: null },
  ...{ sampleRate: 44_100, sound: { start: 2, end: 16, fades: 16 }, left: [] },
  tracks: [track("0", "guide", "Guía"), whole],
  tempo: [{ start: 0, bpm: 120, beatsPerBar: 4, beatUnit: 4, bars: 8 }],
  ...{ tempoSource: "music", first: 1, bars: 7, pickup: 0 },
  parts: [
    { bar: 0, name: "Verso", kind: "verse", early: 0 },
    { bar: 4, name: "Coro", kind: "chorus", early: 0 },
  ],
  ...{ partsSource: "hand", order: null, lines: [{ text: "Canta", bar: 4 }], chords: ["D"] },
  ...{ wave: [], spoken: [] },
  ...news,
});

const drawn = (from: number, to: number) =>
  pack(Float32Array.from({ length: 16 * POINTS }, (_, n) => (n >= from && n < to ? 0.5 : 0)));
const outlines: Outlines = [drawn(0, 40), drawn(40, 320)];
const portions = (peaks: readonly number[] = [0.4, 0.4, 0.4, 0.4]): Portion[] =>
  peaks.map((peak, n) => ({ file: `nueva-${n}.flac`, outline: drawn(80 * n, 320), peak }));
const ids = ({ tracks }: Pick<Recording, "tracks">) => tracks.map(({ id }) => id);

describe("una canción que vino entera", () => {
  it("es la que tiene una sola pista, además de las que orientan", () => {
    expect(wholeOf(one())).toBe(whole);
    expect(wholeOf(one({ tracks: [track("0", "reference")] }))?.id).toBe("0");
    expect(wholeOf(one({ tracks: [whole, track("2", "bass")] }))).toBeNull();
    expect(wholeOf(one({ tracks: [track("0", "click")] }))).toBeNull();
  });

  it("si el nombre dice que es un instrumento, o la hizo la app, no hay nada que separar", () => {
    expect(wholeOf(one({ tracks: [track("0", "keys")] }))).toBeNull();
    expect(wholeOf(one({ split: true }))).toBeNull();
    expect(wholeOf(one({ medley: { songs: [], pieces: [] } }))).toBeNull();
  });

  it("queda en cuatro, en el lugar donde estaba", () => {
    const { recording, outlines: now } = splitUp(one(), outlines, whole, portions());
    expect(ids(recording)).toEqual(["0", "voice", "drums", "bass", "rest"]);
    expect(recording.tracks.map(({ file }) => file).slice(1)).toEqual(
      [0, 1, 2, 3].map((n) => `nueva-${n}.flac`),
    );
    expect(now).toHaveLength(5);
    expect(now[0]).toBe(outlines[0]);
    expect(wholeOf(recording)).toBeNull();
  });

  it("lo que le habían puesto sigue, y empieza donde empezaba", () => {
    const before = one();
    const { recording } = splitUp(before, outlines, whole, portions());
    const { parts, lines, chords, sound, first, bars, title } = recording;
    expect({ parts, lines, first, bars, title, sound }).toEqual({
      parts: before.parts,
      lines: before.lines,
      first: 1,
      bars: 7,
      title: "Firme",
      sound: before.sound,
    });
    expect(chords[0]).toBe("D");
  });

  it("la que no se oye no queda, y se sabe cuál es", () => {
    const { recording, outlines: now } = splitUp(
      one(),
      outlines,
      whole,
      portions([0.002, 0.4, 0.4, 0.4]),
    );
    expect(ids(recording)).toEqual(["0", "drums", "bass", "rest"]);
    expect(recording.left).toEqual([{ name: "Voz", reason: "silent" }]);
    expect(now).toHaveLength(4);
  });

  it("lo que cambiaba en una parte ahora lo hacen todas", () => {
    const quieter = { part: 1, scene: { tracks: { "0": 0, "1": 0.35 }, pad: true } };
    const before = one({
      order: [0, quieter, "pad", { part: 0, scene: { pad: false } }],
      others: [{ id: "corto", name: "Corto", order: [quieter] }],
    });
    const { recording } = splitUp(before, outlines, whole, portions([0.4, 0, 0.4, 0.4]));
    const now = {
      part: 1,
      scene: { tracks: { "0": 0, bass: 0.35, rest: 0.35, voice: 0.35 }, pad: true },
    };
    expect(recording.order).toEqual([0, now, "pad", { part: 0, scene: { pad: false } }]);
    expect(recording.others?.[0]?.order).toEqual([now]);
  });
});
