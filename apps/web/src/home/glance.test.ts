import { describe, expect, it } from "vitest";
import type { Part } from "../song/arrangement";
import type { Recording } from "../song/recording";
import { arrangementsOf, toSong, WAVE } from "../song/recording";
import { formsOf, glance } from "./glance";
import { sketch } from "./strip";

const part = (bar: number, name: string, kind: Part["kind"]): Part => ({
  bar,
  name,
  kind,
  early: 0,
});

/** Doce compases de dos segundos, y cada uno dibujado con su número. */
const song: Recording = {
  id: "prueba",
  added: 0,
  title: "Cuán Grande Es Él",
  credits: "Himno",
  key: "Bb",
  otherKey: null,
  sampleRate: 44_100,
  sound: { start: 0, end: 24, fades: 25 },
  tracks: [],
  left: [],
  tempo: [{ start: 0, bpm: 120, beatsPerBar: 4, beatUnit: 4, bars: 1 }],
  tempoSource: "click",
  first: 0,
  bars: 12,
  pickup: 0,
  parts: [part(0, "Intro", "intro"), part(2, "Verso", "verse"), part(8, "Coro", "chorus")],
  partsSource: "hand",
  order: null,
  lines: [],
  chords: [],
  wave: Array.from({ length: 12 * WAVE }, (_, slot) => Math.floor(slot / WAVE)),
  spoken: [],
};

describe("lo que se ve de cada canción", () => {
  it("como se grabó, de punta a punta", () => {
    const { key, tempo, seconds, parts, unready } = glance(song);
    expect([key, tempo, seconds, unready]).toEqual(["Bb", 120, 24, null]);
    expect(parts.map(({ tone, bars }) => [tone, bars])).toEqual([
      ["intro", 2],
      ["verse", 6],
      ["chorus", 4],
    ]);
    expect(parts[2]?.wave[0]).toBe(8);
    expect(parts[2]?.wave).toHaveLength(4 * WAVE);
  });

  it("con el color que eligieron para una parte", () => {
    const chosen = song.parts.map((part, at) =>
      at === 1 ? { ...part, color: "pink" as const } : part,
    );
    const painted = { ...song, parts: chosen };
    expect(glance(painted).parts.map(({ tone }) => tone)).toEqual(["intro", "pink", "chorus"]);
    const [usual] = formsOf(toSong(painted), arrangementsOf(painted));
    expect(usual.parts.map(({ tone }) => tone)).toEqual(["intro", "pink", "chorus"]);
  });

  it("en otro tono y a otro tempo, como la tocan, sin olvidar cómo era", () => {
    const lower = glance({ ...song, manner: { shift: -3, speed: 1.2 } });
    expect([lower.key, lower.tempo, lower.seconds]).toEqual(["G", 144, 20]);
    expect(lower.recorded).toEqual({ key: "Bb", tempo: 120, seconds: 24 });
    expect(lower.parts).toEqual(glance(song).parts);
  });

  it("con otro orden, dura lo que va a durar", () => {
    const { seconds, parts } = glance({ ...song, order: [2, 1, 2, 2] });
    expect(seconds).toBe(8 + 12 + 8 + 8);
    expect(parts.map(({ tone }) => tone)).toEqual(["chorus", "verse", "chorus", "chorus"]);
  });

  it("una parte que termina antes dura menos, y se la dibuja más corta", () => {
    const { seconds, parts } = glance({ ...song, order: [{ part: 1, less: 6 }, 0] });
    // Seis compases de dos segundos, menos seis golpes de medio.
    expect(seconds).toBe(12 - 3 + 4);
    expect(parts[0]).toMatchObject({ bars: 4.5, seconds: 9 });
    expect(parts[0]?.wave).toHaveLength(4.5 * WAVE);
    // Un compás le queda siempre.
    expect(glance({ ...song, order: [{ part: 1, less: 99 }] }).seconds).toBeCloseTo(2);
  });

  it("de cada orden que tiene se sabe cómo es y cuánto dura, y el de siempre va primero", () => {
    const { forms, seconds } = glance({
      ...song,
      order: [0, 1, 2, 2],
      others: [
        { id: "a", name: "Corto", order: [2] },
        { id: "b", name: "Domingo 27 de diciembre", setlist: "x", order: [0, 1, 2] },
      ],
      manner: { shift: 0, speed: 2 },
    });
    expect(seconds).toBe(16);
    // Lo que duran se cuenta como se grabó: cada repertorio puede ir a otro tempo.
    expect(forms.map(({ id, name, setlist, seconds }) => [id, name, setlist, seconds])).toEqual([
      [undefined, "Siempre", undefined, 32],
      ["a", "Corto", undefined, 8],
      ["b", "Domingo 27 de diciembre", "x", 24],
    ]);
    expect(forms[1]?.parts.map(({ tone }) => tone)).toEqual(["chorus"]);
  });

  it("las partes sin final se ven, y no suman tiempo", () => {
    const { seconds, parts } = glance({ ...song, order: ["pad", 1, "click", 2] });
    expect(seconds).toBe(12 + 8);
    expect(parts.map(({ tone, wave }) => [tone, wave.length])).toEqual([
      ["endless", 0],
      ["verse", 6 * WAVE],
      ["endless", 0],
      ["chorus", 4 * WAVE],
    ]);
  });

  it("dice lo que falta: primero el tempo, que sin él no hay click", () => {
    const unnamed = [...song.parts.slice(0, 2), part(8, "Parte C", "interlude")];
    expect(glance({ ...song, parts: unnamed }).unready).toBe("Partes sin nombre");
    expect(glance({ ...song, parts: unnamed, tempoSource: "guess" }).unready).toBe(
      "Falta el tempo",
    );
  });
});

describe("el dibujo de la lista", () => {
  it("junta lo más fuerte de cada pedazo, y lo que no suena deja una marca", () => {
    expect(sketch([0, 0, 100, 40], 2)).toBe("M0.5 47V53M1.5 0V100");
  });

  it("con más rayitas que dibujo no se rompe", () => {
    expect(sketch([50], 3).match(/M/g)).toHaveLength(3);
    expect(sketch([], 2)).toBe("M0.5 47V53M1.5 47V53");
  });
});
