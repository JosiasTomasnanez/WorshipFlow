import { describe, expect, it } from "vitest";
import type { Tempo } from "./grid";
import { AS_RECORDED } from "./manner";
import {
  evened,
  type Ingredient,
  loudness,
  matched,
  type Piece,
  partIn,
  pieceOf,
  planned,
  seatsOf,
  titled,
  trimmed,
} from "./medley";
import {
  arrangementsOf,
  POINTS,
  pack,
  type Recording,
  type Track,
  toSong,
  WAVE,
} from "./recording";
import { partOf } from "./scene";

const RATE = 44_100;
const track = (id: string, kind: string, name = id, on = true): Track => ({
  ...{ id, kind, name, on, file: `${id}.flac`, damaged: false },
});

/** Dos segundos por compás, con dos compases de cuenta. La banda entra un golpe antes, y al final queda un eco. */
const one = (news: Partial<Recording> = {}): Recording => ({
  id: "uno",
  added: 0,
  title: "Firme en la roca",
  credits: "Alguien",
  key: "D",
  otherKey: null,
  sampleRate: RATE,
  sound: { start: 3.5, end: 28, fades: 30 },
  tracks: [
    track("click", "click", "Click", false),
    track("bat", "drums", "Batería"),
    track("bajo", "bass", "Bajo"),
    track("piano", "keys", "Piano"),
  ],
  left: [],
  tempo: [{ start: 0, bpm: 120, beatsPerBar: 4, beatUnit: 4, bars: 14 }],
  tempoSource: "click",
  first: 2,
  bars: 12,
  pickup: 1,
  parts: [
    { bar: 0, name: "Verso", kind: "verse", early: 0 },
    { bar: 4, name: "Coro", kind: "chorus", early: 2 },
    { bar: 8, name: "Final", kind: "ending", early: 0 },
  ],
  partsSource: "hand",
  order: null,
  lines: [
    { text: "Es [D]firme", bar: 1 },
    { text: "la [G]roca", bar: 5 },
  ],
  chords: ["D", "", "G", "A", "G", "", "D", "A", "D", "D", "D", "D"],
  wave: Array(12 * WAVE).fill(50),
  spoken: [],
  ...news,
});

const sixEight: Tempo = { start: 1, bpm: 90, beatsPerBar: 6, beatUnit: 8, bars: 8 };
/** En 6/8, a otra frecuencia y en otro tono. */
const other = (news: Partial<Recording> = {}): Recording =>
  one({
    ...{ id: "dos", title: "Cuán grande amor", credits: "Otro", key: "E", sampleRate: 48_000 },
    ...{ tempo: [sixEight], first: 0, bars: 8, pickup: 0, sound: { start: 1, end: 17, fades: 17 } },
    tracks: [
      track("perc", "drums", "Percusión"),
      track("bat2", "drums", "Bateria"),
      track("rhodes", "keys", "Rhodes"),
      track("coros", "voices", "Coros"),
    ],
    parts: [
      { bar: 0, name: "Coro", kind: "chorus", early: 0 },
      { bar: 4, name: "Puente", kind: "bridge", early: 1 },
    ],
    lines: [{ text: "Cuán [E]grande", bar: 2 }],
    chords: Array(8).fill("E"),
    ...news,
  });

const as = (recording: Recording, news: Partial<Ingredient> = {}): Ingredient => ({
  ...{ recording, manner: AS_RECORDED, gain: 1 },
  ...news,
});
const plan = (songs: Ingredient[], ...which: [song: number, part: number][]) =>
  planned(
    songs,
    which.map(([song, part]) => pieceOf((songs[song] as Ingredient).recording, song, part)),
  );
/** Como queda en la app, para mirarla con las mismas cuentas con las que se la toca. */
const played = (result: ReturnType<typeof plan>) =>
  toSong(
    one({
      ...result,
      first: 0,
      tracks: result.slots.map(({ id, kind, name }) => track(id, kind, name)),
      wave: Array(result.bars * WAVE).fill(50),
    }),
  );
const slot = (result: ReturnType<typeof plan>, name: string) => {
  const found = result.slots.find((one) => one.name === name);
  if (!found) throw new Error(`no está ${name}: ${result.slots.map((one) => one.name)}`);
  return found;
};

describe("un medley", () => {
  it("pone las partes una atrás de la otra, con su letra y sus acordes", () => {
    const result = plan([as(one()), as(other())], [0, 1], [1, 1], [0, 0]);
    expect(result.parts).toEqual([
      { bar: 0, name: "Coro", kind: "chorus", early: 2 },
      { bar: 4, name: "Puente", kind: "bridge", early: 1 },
      { bar: 8, name: "Verso", kind: "verse", early: 1 },
    ]);
    expect(result.bars).toBe(12);
    expect(result.chords).toEqual(["G", "", "D", "A", "E", "E", "E", "E", "D", "", "G", "A"]);
    expect(result.lines).toEqual([
      { text: "la [G]roca", bar: 1 },
      { text: "Es [D]firme", bar: 9 },
    ]);
  });

  it("cada parte sigue del color que le eligieron en su canción", () => {
    const [verse, ...rest] = one().parts as [Recording["parts"][0]];
    const pink = one({ parts: [{ ...verse, color: "pink" }, ...rest] });
    const result = plan([as(pink), as(other())], [0, 0], [1, 0]);
    expect(result.parts.map(({ color }) => color)).toEqual(["pink", undefined]);
  });

  it("cada parte va con el compás y el tempo de su canción", () => {
    const result = plan([as(one()), as(other())], [0, 1], [1, 0], [0, 2]);
    expect(
      result.tempo.map(({ bpm, beatsPerBar, beatUnit, bars }) => [
        ...[bpm, beatsPerBar, beatUnit, bars],
      ]),
    ).toEqual([
      [120, 4, 4, 4],
      [90, 6, 8, 4],
      [120, 4, 4, 4],
    ]);
    const { sections, timeline } = played(result);
    expect(sections.map(({ start, end }) => Math.round((end - start) / RATE))).toEqual([8, 8, 8]);
    expect(timeline.beats.filter(({ downbeat }) => downbeat)).toHaveLength(12);
  });

  it("de cada archivo sale el pedazo justo, y llega hasta donde empieza lo que sigue", () => {
    const result = plan([as(one()), as(other())], [0, 0], [1, 1], [0, 1]);
    const { pieces, files } = slot(result, "Piano / Rhodes");
    expect(files).toEqual(["piano.flac", "rhodes.flac"]);
    const [verse, bridge, chorus] = pieces;
    const { start } = result.tempo[0] as Tempo;
    const at = (seconds: number) => Math.round((start + seconds) * RATE);
    // El verso se adelanta un golpe, el puente también y el coro, dos.
    expect(verse).toMatchObject({ source: 0, at: at(-0.5), from: 3.5 * RATE, fades: 0 });
    expect(bridge).toMatchObject({ source: 1, at: at(8) - RATE / 3, from: 9 * 48_000 - 16_000 });
    expect(chorus).toMatchObject({ source: 0, at: at(16 - 1), from: 11 * RATE });
    expect(verse?.until).toBe(bridge?.at);
    // El puente es lo último de su canción: se deja sonar lo que quede. Acá no queda nada.
    expect(bridge?.until).toBe(at(16));
    // Terminar en un coro cortaría justo: el golpe que sigue suena y se apaga en un compás.
    expect(chorus).toMatchObject({ until: at(24 + 2), fades: 2 * RATE });
    expect(result.frames).toBe(at(26));
  });

  it("lo que queda sonando al final de una canción se oye sobre la que sigue", () => {
    const result = plan([as(one()), as(other())], [0, 2], [1, 0]);
    const [ending, chorus] = slot(result, "Piano / Rhodes").pieces;
    expect((ending?.until ?? 0) - (chorus?.at ?? 0)).toBe(2 * RATE);
    expect(ending?.fades).toBe(0);
  });

  it("dos partes seguidas de la misma canción no se cortan", () => {
    const result = plan([as(one()), as(other())], [0, 0], [0, 1], [1, 0], [0, 1], [0, 0]);
    const [whole, , ...back] = slot(result, "Piano / Rhodes").pieces;
    expect((whole?.until ?? 0) - (whole?.at ?? 0)).toBe(16.5 * RATE);
    // Y si van al revés que en la grabación, sí.
    expect(back).toHaveLength(2);
  });

  it("junta cada instrumento con el que se llama igual, y si no con uno de su familia", () => {
    const songs = [as(one()), as(other())];
    expect(seatsOf(songs).map(({ name, kind, of }) => [name, kind, of.map((t) => t?.id)])).toEqual([
      ["Batería", "drums", ["bat", "bat2"]],
      ["Bajo", "bass", ["bajo"]],
      ["Piano / Rhodes", "keys", ["piano", "rhodes"]],
      ["Percusión", "drums", [undefined, "perc"]],
      ["Coros", "voices", [undefined, "coros"]],
    ]);
    const { slots } = plan(songs, [0, 0], [1, 0]);
    expect(slots.map(({ id }) => id)).toEqual([
      ...["drums-0", "bass-0", "keys-0", "drums-1", "voices-0"],
    ]);
    // El bajo no está en la segunda: ahí queda en silencio.
    expect(slots[1]?.pieces).toHaveLength(1);
  });

  it("si una canción es un solo archivo, suena con la banda", () => {
    const whole = other({ tracks: [track("todo", "reference", "Mezcla")] });
    const seats = seatsOf([as(one()), as(whole)]);
    expect(seats.at(-1)).toMatchObject({ name: "Mezcla", kind: "other" });
  });

  it("si dos partes se llaman igual, dice de qué canción es cada una", () => {
    const named = (...which: [number, number][]) =>
      plan([as(one()), as(other())], ...which).parts.map(({ name }) => name);
    expect(named([0, 1], [1, 0], [0, 0])).toEqual([
      "Coro · Firme en la roca",
      "Coro · Cuán grande amor",
      "Verso",
    ]);
    expect(named([0, 1], [1, 1])).toEqual(["Coro", "Puente"]);
  });

  it("en otro tono el pad se calla: es uno solo, y va en el de la primera", () => {
    const { key, order } = plan([as(one()), as(other())], [0, 0], [1, 0]);
    expect(key).toBe("D");
    expect(order).toEqual([0, { part: 1, scene: { pad: false } }]);
    // Si menor usa las mismas notas que Re.
    const minor = as(other({ key: "Bm" }));
    expect(plan([as(one()), minor], [0, 0], [1, 0]).order).toBeNull();
  });

  it("cada canción va en el tono y al tempo que se eligió para ella", () => {
    const manner = { shift: -2, speed: 1.2 };
    const result = plan([as(one()), as(other(), { manner, gain: 0.5 })], [0, 1], [1, 0]);
    expect(result.order).toBeNull();
    expect(result.chords.slice(4)).toEqual(["D", "D", "D", "D"]);
    expect(result.lines.at(-1)?.text).toBe("Cuán [D]grande");
    expect(result.tempo.at(-1)?.bpm).toBeCloseTo(108, 2);
    const { files, pieces } = slot(result, "Piano / Rhodes");
    expect(files[1]).toMatch(/^version-rhodes_n-2_1200000/);
    // En esa versión, lo que estaba a un segundo está antes.
    expect(pieces[1]).toMatchObject({ from: Math.round(48_000 / 1.2), gain: 0.5 });
  });

  it("lo que se cuenta y lo que suena caen en el mismo lugar, hasta el final", () => {
    // Un tempo que no da cuadros enteros.
    const odd = { start: 0.123, bpm: 71.83, beatsPerBar: 4, beatUnit: 4, bars: 14 };
    const songs = [
      as(one({ tempo: [odd], sound: { start: 6.4, end: 46.9, fades: 48 } })),
      as(other()),
    ];
    const order: [number, number][] = [];
    for (let turn = 0; turn < 12; turn++) order.push([turn % 2, turn % 2], [turn % 2, 0]);
    const result = plan(songs, ...order);
    const { sections, timeline } = played(result);
    const base = timeline.cuts[0]?.from ?? 0;
    const { pieces } = slot(result, "Piano / Rhodes");
    for (const [index, section] of sections.entries()) {
      const [song, part] = order[index] as [number, number];
      const { recording } = songs[song] as Ingredient;
      const whole = toSong(recording);
      const start = (whole.timeline.cuts[0]?.from ?? 0) + (whole.sections[part]?.start ?? 0);
      // El pedazo que está sonando en ese momento.
      const now = section.start + base;
      const piece = pieces.findLast(({ at, source }) => source === song && at <= now);
      const heard = (piece?.from ?? 0) + (now - (piece?.at ?? 0)) * (recording.sampleRate / RATE);
      expect(Math.abs(heard - start)).toBeLessThan(4);
    }
  });

  it("si una canción se cortó de otra manera, la parte es la que tiene ese compás", () => {
    const piece: Piece = { song: 0, bar: 4, bars: 4 };
    expect(partIn(one(), piece)).toBe(1);
    const joined = one({ parts: one().parts.filter((_, part) => part !== 1) });
    expect(partIn(joined, piece)).toBe(0);
  });

  it("una canción de la que no quedó nada no se guarda", () => {
    const donor = (id: string) => ({ id, title: id, manner: AS_RECORDED });
    const pieces = [{ song: 2, bar: 0, bars: 4 }];
    expect(trimmed({ songs: [donor("a"), donor("b"), donor("c")], pieces })).toEqual({
      songs: [donor("c")],
      pieces: [{ song: 0, bar: 0, bars: 4 }],
    });
  });
});

describe("cómo se arrima una canción a la otra", () => {
  const like = { key: "D", tempo: 120 };
  it("al mismo tono y al mismo tempo, si está cerca", () => {
    const near = other({
      key: "C#m",
      tempo: [{ ...sixEight, beatsPerBar: 4, beatUnit: 4, bpm: 116 }],
    });
    // Do sostenido menor usa las notas de Mi: dos semitonos más abajo son las de Re.
    expect(matched(near, like)).toEqual({ shift: -2, speed: 1.034483 });
  });
  it("si está lejos, como la tocan siempre", () => {
    const usual = { shift: 1, speed: 1.05 };
    expect(matched(other({ key: "G#", manner: usual }), like)).toEqual(usual);
    expect(matched(other({ key: "", manner: undefined }), like)).toEqual(AS_RECORDED);
  });
  it("con el volumen de la primera, sin pasarse", () => {
    const level = (value: number) => pack(new Float32Array(10 * POINTS).fill(value));
    const outlines = [level(1), level(0.2), level(0.2), level(0.1)];
    // El click no cuenta.
    expect(loudness(one(), outlines)).toBeCloseTo(0.3, 1);
    expect(loudness(one(), [])).toBe(0);
    expect([evened(0.2, 0.3), evened(0.9, 0.3), evened(0.01, 0.3), evened(0, 0.3)]).toEqual([
      ...[expect.closeTo(1.5), 0.5, 2, 1],
    ]);
  });
  it("se llama como las dos, sin cortar palabras", () => {
    expect(titled(["Firme", "Cuán grande"])).toBe("Firme + Cuán grande");
    const long = titled(Array(12).fill("Un título largo"));
    expect(long.length).toBeLessThanOrEqual(100);
    expect(long).toMatch(/(largo|Un|título)$/);
  });
});

it("queda como una canción más: se la puede ordenar de otra manera", () => {
  const result = plan([as(one()), as(other())], [0, 0], [1, 0]);
  const whole = one({ ...result, first: 0 });
  expect(arrangementsOf(whole).order.map(partOf)).toEqual([0, 1]);
});
