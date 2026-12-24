import { beforeEach, describe, expect, it, vi } from "vitest";
import { MediaError } from "../audio/media";
import { NoRoom } from "../audio/room";
import { AS_RECORDED, type Manner } from "./manner";
import type { PrepareOptions } from "./prepare-demo";
import { canRemake, prepareTracks, type Tracks } from "./tracks";
import { filesIn, VERSIONS } from "./versions";

const { fake } = vi.hoisted(() => ({
  fake: {
    removed: [] as string[],
    /** Lo que pasa cada vez que se piden las versiones: las pistas que no se pudieron leer, o un error. */
    turns: [] as (string[] | Error)[],
  },
}));

vi.mock("../audio/media.worker?worker", () => ({ default: class {} }));
vi.mock("../audio/storage", () => ({
  removeFile: async (name: string) => void fake.removed.push(name),
}));
vi.mock("./versions", async (original) => {
  const real = await original<typeof import("./versions")>();
  return {
    ...real,
    makeVersions: async (
      stems: Tracks["stems"],
      manner: Manner,
      { onProgress }: { onProgress?(done: number): void },
    ) => {
      const turn = fake.turns.shift() ?? [];
      if (turn instanceof Error) throw turn;
      onProgress?.(0.5);
      return { files: real.filesIn(stems, manner), spoiled: turn };
    },
  };
});

const stems = [
  { file: "cancion-ab-0.flac", kind: "drums" },
  { file: "cancion-ab-1.flac", kind: "keys" },
];
const OWN: Tracks = { stems };
const LOWER: Manner = { shift: -2, speed: 1 };
const FASTER: Manner = { shift: 0, speed: 1.05 };

beforeEach(() => {
  fake.removed.length = 0;
  fake.turns.length = 0;
});

describe("dejar listas las pistas", () => {
  it("como se grabó no hay nada que hacer", async () => {
    fake.turns.push(new Error("no había que pedirlas"));
    expect(await prepareTracks(OWN, AS_RECORDED)).toEqual({
      files: stems.map(({ file }) => file),
      incomplete: false,
    });
  });

  it("dice qué está haciendo, y cuánto le falta", async () => {
    const told = async (tracks: Tracks, manner: Manner) => {
      const seen: unknown[] = [];
      await prepareTracks(tracks, manner, {
        onProgress: ({ text, done }) => seen.push(`${text} ${done}`),
      });
      return seen;
    };
    expect(await told(OWN, LOWER)).toEqual(["Preparando el nuevo tono 0.5"]);
    expect(await told(OWN, FASTER)).toEqual(["Preparando el nuevo tempo 0.5"]);
    expect(await told(OWN, { shift: 1, speed: 1.1 })).toEqual([
      "Preparando el nuevo tono y tempo 0.5",
    ]);
    // Las del himno las hace la app: primero esas, y después la versión.
    const record = async ({ onProgress }: PrepareOptions) => onProgress?.(1, 2);
    expect(await told({ stems, record }, LOWER)).toEqual([
      "Preparando 1 de 2 pistas 0.5",
      "Preparando el nuevo tono 0.5",
    ]);
  });

  it("si una pista cargada no se puede leer, se toca con las demás", async () => {
    fake.turns.push(["cancion-ab-1.flac"]);
    expect(await prepareTracks(OWN, LOWER)).toEqual({
      files: filesIn(stems, LOWER),
      incomplete: true,
    });
    expect(fake.removed).toEqual([]);
  });

  it("si la arruinada la hace la app, se hace de nuevo una vez", async () => {
    const record = vi.fn(async () => {});
    fake.turns.push(["cancion-ab-1.flac"]);
    expect((await prepareTracks({ stems, record }, LOWER)).incomplete).toBe(false);
    expect(fake.removed).toEqual(["cancion-ab-1.flac"]);
    expect(record).toHaveBeenCalledTimes(2);

    fake.turns.push(["cancion-ab-1.flac"], ["cancion-ab-1.flac"]);
    expect((await prepareTracks({ stems, record }, LOWER)).incomplete).toBe(true);
    expect(record).toHaveBeenCalledTimes(4);
  });

  it("si no hay lugar, avisa que como se grabó se puede tocar igual", async () => {
    fake.turns.push(new NoRoom(120));
    await expect(prepareTracks(OWN, LOWER)).rejects.toThrow(
      "Para tocarla así hacen falta unos 120 MB libres. Borrá algo, o tocala como se grabó.",
    );
    fake.turns.push(new MediaError("full", null, "QuotaExceededError"));
    await expect(prepareTracks(OWN, LOWER)).rejects.toThrow("tocala como se grabó");
    // Lo demás pasa como vino: ya se sabe explicar.
    const other = new MediaError("unreadable", 0, "roto");
    fake.turns.push(other);
    await expect(prepareTracks(OWN, LOWER)).rejects.toBe(other);
  });
});

it("una pista que cargó la persona no se puede hacer de nuevo; su versión en otro tono, sí", () => {
  const version = filesIn(stems, LOWER)[1] as string;
  expect(version.startsWith(VERSIONS)).toBe(true);
  expect(canRemake(OWN, "cancion-ab-1.flac")).toBe(false);
  expect(canRemake(OWN, version)).toBe(true);
  expect(canRemake({ stems, record: async () => {} }, "demo-0.flac")).toBe(true);
});
