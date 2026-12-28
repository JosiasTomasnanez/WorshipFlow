import { beforeEach, expect, it, vi } from "vitest";
import { demoSong } from "./demo";
import { prepareDemo } from "./prepare-demo";

/** Los archivos del equipo: si están completos o no. */
const files = new Map<string, boolean>();
const team: FakeMedia[] = [];

vi.mock("../audio/storage", () => ({
  isComplete: async (name: string) => files.get(name) === true,
  removeFile: async (name: string) => void files.delete(name),
  removeOthers: async (prefix: string, keep: (name: string) => boolean) => {
    for (const name of [...files.keys()]) {
      if (name.startsWith(prefix) && !keep(name)) files.delete(name);
    }
  },
}));

type Request = { type: string; stem: number; file: string };

/** Un hilo que termina cada pista cuando la prueba lo dice. */
class FakeMedia {
  work: { request: Request; finish(): void; fail(error: Error): void } | null = null;
  stopped = false;

  static async start() {
    const media = new FakeMedia();
    team.push(media);
    return media;
  }

  ask(request: Request) {
    return new Promise<void>((resolve, reject) => {
      files.set(request.file, false);
      const finish = () => {
        files.set(request.file, true);
        resolve();
      };
      this.work = { request, finish, fail: reject };
    });
  }

  stop() {
    this.stopped = true;
    this.work?.fail(new Error("cerrado"));
  }
}

vi.mock("../audio/media", () => ({ Media: { start: () => FakeMedia.start() } }));

const song = demoSong("short");
const settle = () => new Promise((resolve) => setTimeout(resolve));

beforeEach(() => {
  files.clear();
  team.length = 0;
  const locks = { request: (_name: string, _options: object, work: () => unknown) => work() };
  vi.stubGlobal("navigator", { hardwareConcurrency: 4, locks });
});

/** Termina lo que cada hilo tenga entre manos, hasta que no quede nada. */
async function finishAll() {
  for (let turn = 0; turn < song.stems.length; turn++) {
    for (const media of team) media.work?.finish();
    await settle();
  }
}

it("prepara todas las pistas y la próxima vez no hace ninguna", async () => {
  const progress: number[] = [];
  const first = prepareDemo(song, { onProgress: (done) => progress.push(done) });
  await settle();
  await finishAll();
  const names = await first;
  expect(new Set(names).size).toBe(song.stems.length);
  expect(progress).toEqual(Array.from({ length: song.stems.length + 1 }, (_, n) => n));
  expect(team.every((media) => media.stopped)).toBe(true);

  team.length = 0;
  expect(await prepareDemo(song)).toEqual(names);
  expect(team).toHaveLength(0);
});

it("rehace las que quedaron a medias y borra las de otra versión", async () => {
  const first = prepareDemo(song);
  await settle();
  await finishAll();
  const names = await first;
  files.set(names[3] as string, false);
  files.set("demo-4-0-vieja.flac", true);
  files.set("otra-cosa.flac", true);

  team.length = 0;
  const second = prepareDemo(song);
  await settle();
  expect(team.map((media) => media.work?.request.stem)).toEqual([3]);
  await finishAll();
  await second;
  expect(files.has("demo-4-0-vieja.flac")).toBe(false);
  expect(files.has("otra-cosa.flac")).toBe(true);
});

it("si una falla se frenan todas y no se avisa ningún avance más", async () => {
  const progress: number[] = [];
  const attempt = prepareDemo(song, { onProgress: (done) => progress.push(done) });
  const outcome = expect(attempt).rejects.toThrow("sin espacio");
  await settle();
  team[1]?.work?.fail(new Error("sin espacio"));
  await outcome;
  for (const media of team) media.work?.finish();
  await settle();
  expect(progress).toEqual([0]);
  expect(team.every((media) => media.stopped)).toBe(true);
  // Nada a medio hacer ocupando el lugar que faltaba.
  expect([...files.values()]).not.toContain(false);
});

it("al salir de la pantalla no queda nadie trabajando", async () => {
  const leaving = new AbortController();
  const attempt = prepareDemo(song, { signal: leaving.signal });
  const outcome = expect(attempt).rejects.toThrow();
  await settle();
  leaving.abort();
  await outcome;
  expect(team.every((media) => media.stopped)).toBe(true);
});
