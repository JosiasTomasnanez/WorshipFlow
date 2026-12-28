import { beforeEach, describe, expect, it, vi } from "vitest";
import { MediaError } from "../audio/media";
import type { Problem } from "../audio/media.worker";
import type { Song } from "../song/demo";
import { AS_RECORDED, type Manner } from "../song/manner";
import type { Tracks } from "../song/tracks";
import { filesIn } from "../song/versions";
import { loadTracks } from "./load-tracks";

const { fake } = vi.hoisted(() => ({
  fake: {
    /** Los archivos arruinados, y qué les pasa. */
    broken: new Map<string, string>(),
    opened: [] as { files: readonly string[]; anyway: boolean }[],
    removed: [] as string[],
    prepared: 0,
    incomplete: false,
  },
}));

vi.mock("../audio/media.worker?worker", () => ({ default: class {} }));
vi.mock("../audio/storage", () => ({
  keepFiles: async () => true,
  removeFile: async (name: string) => {
    fake.removed.push(name);
    fake.broken.delete(name);
  },
}));
vi.mock("../song/tracks", async (original) => {
  const real = await original<typeof import("../song/tracks")>();
  const versions = await import("../song/versions");
  return {
    ...real,
    prepareTracks: async ({ stems }: Tracks, manner: Manner) => {
      fake.prepared++;
      return { files: versions.filesIn(stems, manner), incomplete: fake.incomplete };
    },
  };
});
vi.mock("../audio/player", () => ({
  settled: async () => {},
  Player: {
    async open({ files, anyway }: { files: readonly string[]; anyway: boolean }) {
      fake.opened.push({ files, anyway });
      const bad = files.flatMap((file, stem) => (fake.broken.has(file) ? [stem] : []));
      const [first] = bad;
      if (first !== undefined && !anyway) {
        const problem = fake.broken.get(files[first] as string) as Problem;
        throw new MediaError(problem, first, "no se pudo abrir");
      }
      return { unreadable: bad };
    },
  },
}));

const stems = [
  { file: "cancion-ab-0.flac", kind: "drums" },
  { file: "cancion-ab-1.flac", kind: "keys" },
];
const OWN: Tracks = { stems };
const HYMN: Tracks = { stems, record: async () => {} };
const LOWER: Manner = { shift: -2, speed: 1 };
const [, version = ""] = filesIn(stems, LOWER);

const options = (signal = new AbortController().signal) => ({
  onProgress() {},
  signal,
  aside: false,
});
const open = (load: ReturnType<typeof loadTracks>, how = options()) =>
  load({} as AudioContext, { timeline: {} } as Song, how);

beforeEach(() => {
  fake.broken.clear();
  fake.opened.length = 0;
  fake.removed.length = 0;
  fake.prepared = 0;
  fake.incomplete = false;
});

describe("abrir una canción", () => {
  it("una versión arruinada se hace de nuevo, sin que nadie se entere", async () => {
    fake.broken.set(version, "damaged");
    await open(loadTracks(OWN, LOWER));
    expect(fake.removed).toEqual([version]);
    expect(fake.prepared).toBe(2);
    expect(fake.opened.map(({ anyway }) => anyway)).toEqual([false, false]);
  });

  it("si la arruinada es la que cargaron, suenan las demás y no se borra", async () => {
    fake.broken.set("cancion-ab-0.flac", "damaged");
    // Como se grabó, ni siquiera se intenta otra cosa.
    await open(loadTracks(OWN, AS_RECORDED));
    expect(fake.opened.map(({ anyway }) => anyway)).toEqual([true]);
    // En otro tono, la batería es la misma que cargaron.
    await open(loadTracks(OWN, LOWER));
    expect(fake.opened.map(({ anyway }) => anyway)).toEqual([true, false, true]);
    expect(fake.removed).toEqual([]);
  });

  it("si ya se sabe que falta una, no se vuelve a hacer todo", async () => {
    fake.incomplete = true;
    fake.broken.set(version, "missing");
    await open(loadTracks(OWN, LOWER));
    expect(fake.opened).toEqual([{ files: filesIn(stems, LOWER), anyway: true }]);
    expect(fake.removed).toEqual([]);
  });

  it("lo que falló tocando se hace de nuevo la próxima vez", async () => {
    const load = loadTracks(OWN, LOWER);
    const deck = (await open(load)) as unknown as { unreadable: number[] };
    deck.unreadable.push(0, 1);
    await open(load);
    // La batería es la que cargó la persona: esa no se toca.
    expect(fake.removed).toEqual([version]);
  });

  it("si es otra cosa lo que falla, se avisa", async () => {
    fake.broken.set(version, "busy");
    await expect(open(loadTracks(OWN, LOWER))).rejects.toMatchObject({ problem: "busy" });
    expect(fake.removed).toEqual([]);
  });

  it("si una del himno sale mal dos veces, se avisa en vez de tocar sin ella", async () => {
    const removed = fake.broken;
    fake.broken.set(version, "damaged");
    const forever = vi.spyOn(removed, "delete").mockReturnValue(false);
    await expect(open(loadTracks(HYMN, LOWER))).rejects.toMatchObject({ problem: "damaged" });
    expect(fake.prepared).toBe(2);
    forever.mockRestore();
  });

  it("si se fueron de la pantalla, no se rehace nada", async () => {
    fake.broken.set(version, "damaged");
    const leaving = new AbortController();
    leaving.abort();
    const opening = open(loadTracks(OWN, LOWER), options(leaving.signal));
    await expect(opening).rejects.toMatchObject({ problem: "damaged" });
    expect(fake.removed).toEqual([]);
  });
});
