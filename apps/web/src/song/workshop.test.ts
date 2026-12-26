import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { HYMN } from "./demo";
import { AS_RECORDED, type Manner } from "./manner";
import type { Recording } from "./recording";
import { planned, type Setlist } from "./setlist";
import type { Tracks } from "./tracks";
import { VERSIONS } from "./versions";
import { Workshop, wishes } from "./workshop";

const { shelves, storage, work } = vi.hoisted(() => ({
  shelves: { songs: [] as unknown[], plans: [] as unknown[] },
  storage: { files: new Set<string>() },
  work: {
    /** Lo que se pidió preparar, en orden, y cómo terminarlo. */
    asked: [] as { files: readonly string[]; end: (error?: unknown) => void }[],
    report: (_: number) => {},
  },
}));

vi.mock("./library", () => ({ library: { all: async () => shelves.songs, watch() {} } }));
vi.mock("./setlists", () => ({ setlists: { all: async () => shelves.plans, watch() {} } }));
vi.mock("../audio/media.worker?worker", () => ({ default: class {} }));
vi.mock("../audio/storage", () => ({
  isComplete: async (name: string) => storage.files.has(name),
  removeOthers: async (prefix: string, keep: (name: string) => boolean) => {
    for (const name of storage.files) {
      if (name.startsWith(prefix) && !keep(name)) storage.files.delete(name);
    }
  },
}));
vi.mock("./tracks", async (original) => {
  const real = await original<typeof import("./tracks")>();
  const { filesIn } = await import("./versions");
  return {
    ...real,
    prepareTracks: (
      { stems }: Tracks,
      manner: Manner,
      how: { signal: AbortSignal; onProgress(progress: { done: number }): void },
    ) =>
      new Promise<void>((resolve, reject) => {
        const files = filesIn(stems, manner);
        work.report = (done) => how.onProgress({ done });
        how.signal.addEventListener("abort", () => reject(how.signal.reason));
        work.asked.push({
          files,
          end: (error) => {
            if (error) return reject(error);
            for (const file of files) storage.files.add(file);
            resolve();
          },
        });
      }),
  };
});

const LOWER: Manner = { shift: -2, speed: 1 };
const FASTER: Manner = { shift: 0, speed: 1.05 };

const song = (id: string, manner?: Manner, kind = "keys"): Recording => ({
  ...{ id, added: 1, title: id, credits: "", key: "D", otherKey: null, sampleRate: 44_100 },
  ...{ sound: { start: 0, end: 16, fades: 16 }, left: [], pickup: 0, first: 0, bars: 8 },
  tracks: [{ id: "0", file: `cancion-${id}-0.flac`, name: "", kind, on: true, damaged: false }],
  ...{ tempo: [], tempoSource: "click", partsSource: "voice", order: null, parts: [] },
  ...{ lines: [], chords: [], wave: [], spoken: [], manner },
});
const plan = (date: string, ...entries: [song: string, manner?: Manner][]): Setlist => ({
  ...{ id: date, added: 1, name: "", date },
  entries: entries.map(([id, manner]) => ({ ...planned(id, ""), manner })),
});
const TODAY = new Date(2026, 11, 24);

describe("qué hace falta preparar", () => {
  const ids = (songs: Recording[], plans: Setlist[], hymn = AS_RECORDED) =>
    wishes(songs, plans, hymn, TODAY).map(({ id }) => id);

  it("solo lo que no va como se grabó", () => {
    expect(ids([song("a"), song("b", LOWER)], [])).toEqual(["b -2 1"]);
    expect(ids([], [], FASTER)).toEqual([`${HYMN} 0 1.05`]);
  });

  it("primero el repertorio más cercano, y al final las demás", () => {
    const songs = [song("a", LOWER), song("b"), song("c", LOWER)];
    const plans = [
      plan("2027-01-03", ["b", FASTER]),
      plan("2026-12-27", ["c"], [HYMN, LOWER], ["b", LOWER]),
    ];
    expect(ids(songs, plans)).toEqual([
      ...["c -2 1", `${HYMN} -2 1`, "b -2 1"],
      ...["b 0 1.05", "a -2 1"],
    ]);
  });

  it("lo que ya pasó, no; y lo que no está en este equipo, tampoco", () => {
    const plans = [plan("2026-12-20", ["a", LOWER]), plan("2026-12-27", ["borrada", LOWER])];
    expect(ids([song("a")], plans)).toEqual([]);
  });

  it("lo que se ensaya más lento, después de todo lo demás", () => {
    const slowed = [
      { song: "a", pace: 0.8 as const, manner: { shift: 0, speed: 0.8 } },
      { song: "borrada", pace: 0.8 as const, manner: { shift: 0, speed: 0.8 } },
    ];
    const found = wishes([song("a"), song("b", LOWER)], [], AS_RECORDED, TODAY, slowed);
    expect(found.map(({ id }) => id)).toEqual(["b -2 1", "a 0 0.8"]);
  });

  it("una que va siempre en otro tono, en un repertorio puede ir como se grabó", () => {
    expect(ids([song("a", LOWER)], [plan("2026-12-27", ["a", AS_RECORDED])])).toEqual(["a -2 1"]);
  });
});

describe("el taller", () => {
  let shop: Workshop;
  const later = (ms = 1100) => vi.advanceTimersByTimeAsync(ms);
  const step = (id: string, manner: Manner) => shop.making(id, manner)?.step;
  const last = () => work.asked.at(-1) as (typeof work.asked)[number];

  beforeEach(() => {
    vi.useFakeTimers({ now: TODAY });
    vi.stubGlobal("localStorage", { getItem: () => null });
    shelves.songs = [];
    shelves.plans = [];
    storage.files.clear();
    work.asked.length = 0;
    shop = new Workshop();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("las hace de a una, y va contando cómo va", async () => {
    shelves.songs = [song("a", LOWER), song("b", LOWER)];
    let told = 0;
    shop.subscribe(() => told++);
    shop.refresh();
    expect(step("a", LOWER)).toBeUndefined();
    await later();
    expect([step("a", LOWER), step("b", LOWER)]).toEqual(["making", "waiting"]);
    const before = told;
    work.report(0.503);
    expect(shop.making("a", LOWER)).toEqual({ step: "making", done: 0.503 });
    // Menos de un uno por ciento no se vería: no vale la pena redibujar.
    work.report(0.504);
    expect(told).toBe(before + 1);
    last().end();
    await later();
    expect([step("a", LOWER), step("b", LOWER)]).toEqual(["ready", "making"]);
    last().end();
    await later();
    expect(step("b", LOWER)).toBe("ready");
    expect(work.asked).toHaveLength(2);
  });

  it("si ya estaba hecha, no la hace de nuevo", async () => {
    shelves.songs = [song("a", LOWER)];
    storage.files.add(wishes([song("a", LOWER)], [], AS_RECORDED, TODAY)[0]?.files[0] as string);
    shop.refresh();
    await later();
    expect(step("a", LOWER)).toBe("ready");
    expect(work.asked).toHaveLength(0);
  });

  it("mientras tocan no trabaja, y después sigue con lo que faltaba", async () => {
    shelves.songs = [song("a", LOWER)];
    shop.refresh();
    await later();
    const release = shop.hold();
    await later();
    expect(step("a", LOWER)).toBe("waiting");
    shop.refresh();
    await later();
    expect(work.asked).toHaveLength(1);
    release();
    release();
    await later();
    expect(step("a", LOWER)).toBe("making");
    expect(work.asked).toHaveLength(2);
    // Uno solo que lo necesite alcanza para que pare.
    const [one, other] = [shop.hold(), shop.hold()];
    one();
    await later();
    expect(step("a", LOWER)).toBe("waiting");
    other();
    await later();
    expect(step("a", LOWER)).toBe("making");
  });

  it("si eligen otro tono deja el de antes, y borra lo que ya no hace falta", async () => {
    shelves.songs = [song("a", LOWER)];
    shop.refresh();
    await later();
    last().end();
    await later();
    const [old] = last().files;
    expect(storage.files.has(old as string)).toBe(true);

    shelves.songs = [song("a", FASTER)];
    shop.refresh();
    await later();
    expect(storage.files.size).toBe(0);
    expect([step("a", LOWER), step("a", FASTER)]).toEqual([undefined, "making"]);

    // Y si lo cambian a mitad de camino, no lo termina.
    shelves.songs = [song("a", LOWER)];
    shop.refresh();
    await later();
    expect([step("a", LOWER), step("a", FASTER)]).toEqual(["making", undefined]);
    expect(last().files).toEqual([old]);
  });

  it("si corrigen de qué familia es una pista, la hace otra vez", async () => {
    shelves.songs = [song("a", LOWER)];
    shop.refresh();
    await later();
    last().end();
    await later();
    shelves.songs = [song("a", LOWER, "voices")];
    shop.refresh();
    await later();
    expect(step("a", LOWER)).toBe("making");
    expect(last().files).not.toEqual(work.asked[0]?.files);
  });

  it("una que no se pudo no frena a las demás, y se intenta de nuevo", async () => {
    shelves.songs = [song("a", LOWER), song("b", LOWER)];
    shop.refresh();
    await later();
    last().end(new Error("se rompió"));
    await later();
    expect(shop.making("a", LOWER)).toMatchObject({
      step: "failed",
      problem: expect.stringContaining("se rompió"),
    });
    last().end();
    await later();
    expect(step("b", LOWER)).toBe("ready");
    shop.refresh();
    await later();
    expect(step("a", LOWER)).toBe("making");
  });

  it("nunca borra una pista cargada", async () => {
    storage.files.add("cancion-a-0.flac").add(`${VERSIONS}cancion-vieja-0_n1_1000000_1.flac`);
    shelves.songs = [song("a")];
    shop.refresh();
    await later();
    expect([...storage.files]).toEqual(["cancion-a-0.flac"]);
  });
});
