import { beforeEach, describe, expect, it, vi } from "vitest";
import { type Recording, WAVE } from "../song/recording";
import {
  clashing,
  type Draft,
  draftOf,
  EMPTY,
  type Known,
  keepDraft,
  missing,
  NEW,
  placesOf,
  reopened,
  titleOf,
  withManner,
  withMoved,
  withoutPiece,
  withoutSong,
  withPart,
  withSongs,
} from "./draft";

const song = (id: string, key: string, bpm: number, news: Partial<Recording> = {}): Recording => ({
  ...{ id, added: 1, title: `Canción ${id}`, credits: "", key, otherKey: null },
  ...{ sampleRate: 44_100, sound: { start: 0, end: 16, fades: 16 }, left: [], pickup: 0 },
  tracks: [{ id: "0", file: "x", name: "Piano", kind: "keys", on: true, damaged: false }],
  tempo: [{ start: 0, bpm, beatsPerBar: 4, beatUnit: 4, bars: 8 }],
  ...{ tempoSource: "click", first: 0, bars: 8, partsSource: "hand", order: null },
  parts: [
    { bar: 0, name: "Verso", kind: "verse", early: 0 },
    { bar: 4, name: "Coro", kind: "chorus", early: 0 },
  ],
  ...{ lines: [], chords: [], wave: Array(8 * WAVE).fill(50), spoken: [] },
  ...news,
});
const known: Known = new Map(
  [song("a", "D", 100), song("b", "E", 105), song("c", "G#", 70)].map((one) => [one.id, one]),
);
const joined = (...parts: [number, number][]): Draft =>
  parts.reduce(
    (draft, [which, part]) => withPart(draft, which, part, known),
    withSongs(EMPTY, ["a", "b", "c"], known),
  );
const manners = ({ songs }: Draft) => songs.map(({ manner: { shift, speed } }) => [shift, speed]);

describe("las canciones de un medley", () => {
  it("van en el tono y al tempo de la primera, si están cerca", () => {
    expect(manners(joined())).toEqual([
      [0, 1],
      [-2, 0.952381],
      [0, 1],
    ]);
  });

  it("si la primera cambia, la siguen. La que eligieron a mano queda como la pusieron", () => {
    const up = withManner(joined(), 0, { shift: 1, speed: 1 }, known);
    expect(manners(up)[1]).toEqual([-1, 0.952381]);
    const own = withManner(joined(), 1, { shift: 3, speed: 1 }, known);
    expect(manners(withManner(own, 0, { shift: 1, speed: 1 }, known))[1]).toEqual([3, 1]);
  });

  it("no va dos veces la misma, ni una que no está", () => {
    const twice = withSongs(joined(), ["a", "nada", "b"], known);
    expect(twice.songs.map(({ id }) => id)).toEqual(["a", "b", "c"]);
  });

  it("al quitar una se van sus partes, y las demás siguen siendo de quien eran", () => {
    const { songs, pieces } = withoutSong(joined([0, 1], [1, 0], [2, 1]), 1);
    expect(songs.map(({ id }) => id)).toEqual(["a", "c"]);
    expect(pieces.map((piece) => [piece.song, piece.bar])).toEqual([
      [0, 4],
      [1, 4],
    ]);
  });
});

describe("el orden", () => {
  it("cada parte dice en qué lugares va", () => {
    const draft = joined([0, 1], [1, 0], [0, 1]);
    expect(placesOf(draft, 0, known.get("a") as Recording)).toEqual([[], [1, 3]]);
    expect(placesOf(withMoved(draft, 1, 0), 0, known.get("a") as Recording)).toEqual([[], [2, 3]]);
    expect(placesOf(withoutPiece(draft, 0), 0, known.get("a") as Recording)).toEqual([[], [2]]);
  });

  it("dice qué falta para armarlo", () => {
    expect(missing(joined(), known)).toMatch(/^Tocá las partes/);
    expect(missing(joined([0, 0], [0, 1]), known)).toBe("Falta sumar una parte de otra canción.");
    expect(missing(joined([0, 0], [1, 1]), known)).toBe("");
    const without = new Map([...known].filter(([id]) => id !== "c"));
    expect(missing(joined([0, 0], [1, 1]), without)).toContain("«Canción c» no está");
  });

  it("avisa en cuáles se calla el pad", () => {
    expect(clashing(joined([0, 0], [1, 1], [2, 0], [2, 1]), known)).toEqual(["«Canción c»"]);
    expect(clashing(joined([0, 0], [1, 1]), known)).toEqual([]);
  });
});

describe("el nombre", () => {
  it("es el de las canciones que van, hasta que le pongan otro", () => {
    const draft = joined([0, 0], [1, 1]);
    expect(titleOf(draft)).toBe("Canción a + Canción b");
    expect(titleOf({ ...draft, title: "Adoración" })).toBe("Adoración");
  });

  it("al volver a abrirlo, sigue saliendo de las canciones si nunca lo cambiaron", () => {
    const { songs, pieces } = joined([0, 0], [1, 1]);
    const medley = { songs: songs.slice(0, 2), pieces };
    const built = (title: string) => reopened(song("m", "D", 100, { medley, title }))?.title;
    expect(built("Canción a + Canción b")).toBe("");
    expect(built("Adoración")).toBe("Adoración");
    expect(reopened(song("a", "D", 100))).toBeNull();
  });
});

describe("lo que quedó sin armar", () => {
  const store = new Map<string, string>();
  beforeEach(() => {
    store.clear();
    vi.stubGlobal("localStorage", {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => void store.set(key, value),
      removeItem: (key: string) => void store.delete(key),
    });
  });
  it("se guarda, y se borra", () => {
    const draft = joined([0, 0]);
    keepDraft(NEW, draft);
    expect(draftOf(NEW)).toEqual(draft);
    keepDraft(NEW, null);
    expect(draftOf(NEW)).toBeNull();
  });
  it("si no se entiende, es como si no estuviera", () => {
    const { songs } = joined();
    const wrong = [{}, { title: "", songs, pieces: [{ song: 9, bar: 0, bars: 4 }] }];
    for (const one of [...wrong, { title: "", songs: [{ id: "a", title: "a" }], pieces: [] }]) {
      keepDraft(NEW, one as unknown as Draft);
      expect(draftOf(NEW)).toBeNull();
    }
  });
});
