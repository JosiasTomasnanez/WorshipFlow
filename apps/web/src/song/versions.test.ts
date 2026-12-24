import { beforeEach, describe, expect, it, vi } from "vitest";
import { MediaError } from "../audio/media";
import type { MediaRequest, Problem } from "../audio/media.worker";
import { NoRoom } from "../audio/room";
import { AS_RECORDED } from "./manner";
import { filesIn, makeVersions, type Stem, VERSIONS } from "./versions";

/** Los archivos del equipo: si están completos o no. */
const files = new Map<string, boolean>();
/** Las pistas que no se pueden leer, y por qué. */
const broken = new Map<string, Problem>();
const team: FakeMedia[] = [];
const asked: MediaRequest[] = [];

vi.mock("../audio/storage", () => ({
  isComplete: async (name: string) => files.get(name) === true,
  removeFile: async (name: string) => void files.delete(name),
  removeOthers: async () => {},
  sizeOf: async () => 10_000_000,
}));

/** Un hilo que hace lo que le piden enseguida. */
class FakeMedia {
  stopped = false;

  static async start() {
    const media = new FakeMedia();
    team.push(media);
    return media;
  }

  async ask(request: MediaRequest, _: unknown, onProgress?: (part: number) => void) {
    asked.push(request);
    await settle();
    if (this.stopped) throw new MediaError("unknown", null, "cerrado");
    onProgress?.(0.5);
    if (request.type === "cuts") return [[0, 0, 0]];
    if (request.type !== "change") return null;
    files.set(request.to, false);
    const problem = broken.get(request.file);
    if (problem) throw new MediaError(problem, null, "no se pudo");
    await settle();
    onProgress?.(1);
    files.set(request.to, true);
    return null;
  }

  stop() {
    this.stopped = true;
  }
}

vi.mock("../audio/media", async (original) => ({
  ...(await original<typeof import("../audio/media")>()),
  Media: { start: () => FakeMedia.start() },
}));
vi.mock("../audio/media.worker?worker", () => ({ default: class {} }));

const settle = () => new Promise((resolve) => setTimeout(resolve));

const stem = (n: number, kind: string): Stem => ({ file: `cancion-ab-${n}.flac`, kind });
const STEMS = [
  stem(0, "click"),
  stem(1, "drums"),
  stem(2, "drums"),
  stem(3, "bass"),
  stem(4, "voices"),
];
const LOWER = { shift: -2, speed: 1 };
const FASTER = { shift: 0, speed: 1.05 };
const BOTH = { shift: -2, speed: 1.05 };

beforeEach(() => {
  files.clear();
  broken.clear();
  team.length = 0;
  asked.length = 0;
  for (const { file } of STEMS) files.set(file, true);
  vi.stubGlobal("navigator", {
    hardwareConcurrency: 4,
    locks: { request: (_name: string, _options: object, work: () => unknown) => work() },
    storage: { estimate: async () => ({ quota: 1e9, usage: 0 }) },
  });
});

describe("qué archivo se toca", () => {
  const own = STEMS.map(({ file }) => file);

  it("como se grabó, los de la grabación", () => {
    expect(filesIn(STEMS, AS_RECORDED)).toEqual(own);
  });

  it("en otro tono, la batería y el click son los mismos", () => {
    const lower = filesIn(STEMS, LOWER);
    expect(lower.slice(0, 3)).toEqual(own.slice(0, 3));
    expect(lower.slice(3).every((file) => file.startsWith(`${VERSIONS}cancion-ab-`))).toBe(true);
  });

  it("a otro tempo cambian todos, y el ritmo sirve para cualquier tono", () => {
    const faster = filesIn(STEMS, FASTER);
    expect(new Set([...faster, ...own]).size).toBe(STEMS.length * 2);
    const both = filesIn(STEMS, BOTH);
    expect(both.slice(0, 3)).toEqual(faster.slice(0, 3));
    expect(both[3]).not.toBe(faster[3]);
  });

  it("si cambia qué baterías suenan, se cortan de nuevo todas juntas", () => {
    const faster = filesIn(STEMS, FASTER);
    const without = filesIn([...STEMS.slice(0, 2), ...STEMS.slice(3)], FASTER);
    expect(without[0]).toBe(faster[0]);
    expect(without[1]).not.toBe(faster[1]);
    expect(without[2]).toBe(faster[3]);
  });

  it("si una pista pasa a ser de otra familia, se hace de la otra manera", () => {
    const sung = filesIn([stem(3, "voices")], BOTH);
    expect(sung).not.toEqual(filesIn([stem(3, "bass")], BOTH));
  });
});

describe("hacer las que faltan", () => {
  it("se hacen una vez, y la próxima no se hace nada", async () => {
    const heard: number[] = [];
    const { files: made, spoiled } = await makeVersions(STEMS, BOTH, {
      onProgress: (part) => heard.push(part),
    });
    expect(made).toEqual(filesIn(STEMS, BOTH));
    expect(made.every((file) => files.get(file))).toBe(true);
    expect(spoiled).toEqual([]);
    expect(team.every((media) => media.stopped)).toBe(true);
    // Nunca vuelve para atrás, y termina en el final.
    expect(heard).toEqual(heard.toSorted((a, b) => a - b));
    expect([heard[0], heard.at(-1)]).toEqual([0, 1]);

    asked.length = 0;
    team.length = 0;
    await makeVersions(STEMS, BOTH, { onProgress: () => expect.unreachable() });
    expect(team).toHaveLength(0);
  });

  it("cada una de la forma que le toca, y los golpes se buscan una vez por grupo", async () => {
    await makeVersions(STEMS, BOTH);
    const cuts = asked.filter((request) => request.type === "cuts").map(({ files }) => files);
    expect(cuts.toSorted()).toEqual([
      ["cancion-ab-0.flac"],
      ["cancion-ab-1.flac", "cancion-ab-2.flac"],
    ]);
    const changes = asked.filter((request) => request.type === "change");
    const how = Object.fromEntries(changes.map(({ file, has }) => [file, has]));
    expect(how).toEqual({
      "cancion-ab-0.flac": { rhythm: [[0, 0, 0]] },
      "cancion-ab-1.flac": { rhythm: [[0, 0, 0]] },
      "cancion-ab-2.flac": { rhythm: [[0, 0, 0]] },
      "cancion-ab-3.flac": "notes",
      "cancion-ab-4.flac": "voices",
    });
    for (const change of changes) expect(change).toMatchObject({ semitones: -2, speed: 1.05 });
  });

  it("si solo cambia el tono, el ritmo no se toca", async () => {
    await makeVersions(STEMS, LOWER);
    expect(asked.map(({ type }) => type)).toEqual(["change", "change"]);
  });

  it("una pista que no se puede leer no frena a las demás", async () => {
    broken.set("cancion-ab-3.flac", "damaged");
    const { files: made, spoiled } = await makeVersions(STEMS, BOTH);
    expect(spoiled).toEqual(["cancion-ab-3.flac"]);
    expect(made.map((file) => files.get(file))).toEqual([true, true, true, undefined, true]);
  });

  it("con el equipo lleno se frena todo, y no queda nada a medio hacer", async () => {
    broken.set("cancion-ab-4.flac", "full");
    await expect(makeVersions(STEMS, BOTH)).rejects.toMatchObject({ problem: "full" });
    expect(team.every((media) => media.stopped)).toBe(true);
    expect([...files.values()]).not.toContain(false);
  });

  it("si no va a entrar lo dice antes de empezar", async () => {
    const estimate = async () => ({ quota: 1e9, usage: 0.99e9 });
    vi.stubGlobal("navigator", { ...navigator, storage: { estimate } });
    await expect(makeVersions(STEMS, BOTH)).rejects.toBeInstanceOf(NoRoom);
    expect(asked).toHaveLength(0);
  });

  it("mientras suena otra trabaja uno solo", async () => {
    await makeVersions(STEMS, BOTH, { aside: true });
    expect(team).toHaveLength(1);
  });

  it("si se van a otra cosa, para", async () => {
    const leaving = new AbortController();
    const attempt = makeVersions(STEMS, BOTH, { signal: leaving.signal });
    const outcome = expect(attempt).rejects.toBe("chau");
    await settle();
    leaving.abort("chau");
    await outcome;
    expect(team.every((media) => media.stopped)).toBe(true);
    expect([...files.values()]).not.toContain(false);
  });
});
