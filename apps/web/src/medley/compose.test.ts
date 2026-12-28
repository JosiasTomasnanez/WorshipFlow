import { expect, it } from "vitest";
import { readCopy, written } from "../copy/format";
import { type Ingredient, type Medley, planned } from "../song/medley";
import { POINTS, pack, type Recording, WAVE } from "../song/recording";
import { compose } from "./compose";
import { EMPTY, withPart, withSongs } from "./draft";

const song = (id: string, name: string): Recording => ({
  ...{ id, added: 1, title: name, credits: "Alguien", key: "D", otherKey: null },
  ...{ sampleRate: 44_100, sound: { start: 0, end: 16, fades: 16 }, left: [], pickup: 0 },
  tracks: [
    { id: "bajo", file: `${id}-0.flac`, name: "Bajo", kind: "bass", on: true, damaged: false },
    { id: "click", file: `${id}-1.flac`, name: "Click", kind: "click", on: true, damaged: false },
  ],
  tempo: [{ start: 0, bpm: 120, beatsPerBar: 4, beatUnit: 4, bars: 8 }],
  ...{ tempoSource: "click", first: 0, bars: 8, partsSource: "hand", order: null },
  parts: [
    { bar: 0, name: "Verso", kind: "verse", early: 0 },
    { bar: 4, name: "Coro", kind: "chorus", early: 0 },
  ],
  ...{ lines: [], chords: [], wave: Array(8 * WAVE).fill(50), spoken: [] },
});
const known = new Map(["a", "b"].map((id) => [id, song(id, `Canción ${id}`)]));
const chosen = (...parts: [number, number][]): Medley => {
  const { songs, pieces } = parts.reduce(
    (draft, [which, part]) => withPart(draft, which, part, known),
    withSongs(EMPTY, ["a", "b"], known),
  );
  return { songs, pieces };
};
const built = (medley: Medley, before?: Recording) => {
  const songs = medley.songs.map(
    ({ id, manner }): Ingredient => ({ recording: known.get(id) as Recording, manner, gain: 1 }),
  );
  const plan = planned(songs, medley.pieces);
  const joined = plan.slots.map((_, index) => ({
    ...{ file: `cancion-m-${index}.flac`, damaged: false },
    outline: pack(new Float32Array(17 * POINTS).fill(0.5)),
  }));
  const credits = ["Alguien", "Alguien"];
  return compose({ id: "m", title: "", credits, medley, plan, joined, before }).recording;
};
/** Lo que llega a otro equipo. */
const travelled = (recording: Recording) => {
  const files = recording.tracks.map((_, index) => ({ path: `${index}.flac`, size: 1, crc: 0 }));
  const outlines = recording.tracks.map(() => "AAAA");
  const songs = [{ recording, files, outlines, own: {} }];
  return readCopy(written({ songs, setlists: [] })).songs[0];
};

it("queda como una canción más, que se puede llevar a otro equipo", () => {
  const medley = chosen([0, 1], [1, 0]);
  const recording = built(medley);
  expect(recording).toMatchObject({
    ...{ title: "Canción a + Canción b", credits: "Alguien", bars: 8, first: 0 },
    tracks: [{ id: "bass-0", file: "cancion-m-0.flac", name: "Bajo", kind: "bass", on: true }],
    parts: [{ name: "Coro" }, { name: "Verso" }],
  });
  expect(recording.wave).toHaveLength(8 * WAVE);
  // El click lo pone la app: los de las canciones no van.
  expect(recording.tracks).toHaveLength(1);
  expect(travelled(recording)?.recording.medley).toEqual(medley);
});

it("si dice partes de una canción que no nombra, no es una copia sana", () => {
  const recording = built(chosen([0, 1], [1, 0]));
  const [donor] = recording.medley?.songs ?? [];
  const broken = { ...recording, medley: { ...recording.medley, songs: [donor] } };
  expect(() => travelled(broken as Recording)).toThrow();
});

it("al volver a armarlo siguen el nombre de otros, los temas y los otros órdenes", () => {
  const first = built(chosen([0, 1], [1, 0]));
  const before: Recording = {
    ...first,
    ...{ added: 7, credits: "El equipo", themes: ["Adoración"], manner: { shift: 1, speed: 1 } },
    others: [{ id: "corto", name: "Corto", order: [1, 0] }],
  };
  const now = built(chosen([1, 0], [0, 0], [0, 1]), before);
  expect(now).toMatchObject({
    ...{ added: 7, credits: "El equipo", themes: ["Adoración"], manner: { shift: 1, speed: 1 } },
  });
  // «Verso» ahora está en las dos canciones y cambió de nombre, pero es el mismo pedazo.
  expect(now.parts.map(({ name }) => name)).toEqual([
    ...["Verso · Canción b", "Verso · Canción a", "Coro"],
  ]);
  expect(now.others?.[0]?.order).toEqual([0, 2]);
});
