import type { Incoming } from "../audio/incoming";
import { Media, MediaError } from "../audio/media";
import { keepFiles, removeFile } from "../audio/storage";
import type { Heard } from "../song/heard";
import { addSong, LOADING, sweep, trackFile } from "../song/library";
import { bandOf, type LeftOut, pack, type Recording, type Track } from "../song/recording";
import type { Bundle, Loose } from "./collect";
import { compose, needsBand, switchedOn, told } from "./compose";
import { trackNames } from "./names";

export interface TrackProgress {
  name: string;
  /** Cuánto va, de 0 a 1. */
  part: number;
  /** Su dibujo, cuando ya está guardada. */
  outline?: Uint8Array;
  /** Por qué no va a estar en la canción. */
  left?: LeftOut["reason"];
}

export interface LoadProgress {
  title: string;
  step: "tracks" | "listening";
  tracks: readonly TrackProgress[];
}

/** No quedó ninguna pista que sirva. */
export class NothingToPlay extends Error {}

/** Falta lugar, y se supo antes de empezar. Son megas. */
export class NoRoom extends Error {
  readonly needed: number;

  constructor(needed: number) {
    super(`hacen falta ${needed} MB`);
    this.needed = needed;
  }
}

interface LoadOptions {
  onProgress?(progress: LoadProgress): void;
  signal?: AbortSignal;
}

/** Más bajo que esto es ruido de una pista vacía. */
const SILENCE = 0.001;
const EMPTY = "vacía";
const reasonOf = ({ message, problem }: MediaError): LeftOut["reason"] => {
  if (message === EMPTY) return "silent";
  return problem === "unsupported" ? "unsupported" : "unreadable";
};
/** Con esto no se puede seguir con ninguna pista. */
const STOPPERS = new Set<unknown>(["full", "blocked", "busy"]);
/** Entre lo que ocupa una canción sin comprimir y lo que ocupa guardada, por lo bajo. */
const SMALLEST = 0.2;

const GUIDES = new Set(["click", "guide"]);

/**
 * Deja una canción lista para tocar. De a una: con la app abierta en dos ventanas, la segunda espera. Si
 * algo sale mal no queda nada a medias.
 */
export const loadSong = (bundle: Bundle, options: LoadOptions = {}): Promise<Recording> =>
  navigator.locks.request(LOADING, options.signal ? { signal: options.signal } : {}, () =>
    load(bundle, options),
  );

async function load(bundle: Bundle, { onProgress, signal }: LoadOptions): Promise<Recording> {
  await sweep();
  void keepFiles();

  const paths = bundle.tracks.map(({ path }) => path);
  const label = told(bundle.name, paths);
  const names = trackNames(paths, label.title);
  const id = crypto.randomUUID().slice(0, 8);
  const progress: TrackProgress[] = names.map((name) => ({ name, part: 0 }));
  const report = (step: LoadProgress["step"]) =>
    onProgress?.({ title: label.title, step, tracks: [...progress] });
  report("tracks");

  const team = new Team(signal);
  try {
    const kinds = await kindsOf(team, paths, label.title);
    const inBand = bandOf(kinds.map((kind) => ({ kind })));
    const played = (kind: string) => inBand({ kind }) && !GUIDES.has(kind);
    const { rate, bytes } = await team.run((media) => measure(media, bundle.tracks));
    // Las que vienen comprimidas se abren de a una, en un archivo aparte.
    const largest = Math.max(...bundle.tracks.map(({ source }) => source.unpacked ?? 0));
    await checkRoom(bytes, largest);

    const sums = { band: new Sum(), harmony: new Sum(), click: new Sum(), guide: new Sum() };
    let together = false;
    const kept = new Map<number, { track: Omit<Track, "on">; outline: Uint8Array }>();
    await team.each(bySize(bundle.tracks), async (media, index) => {
      const { path, source } = bundle.tracks[index] as Loose;
      const change = (changes: Partial<TrackProgress>) => {
        progress[index] = { ...(progress[index] as TrackProgress), ...changes };
        report("tracks");
      };
      const kind = kinds[index] as string;
      const file = trackFile(id, index);
      const guides = GUIDES.has(kind);
      try {
        const result = await media.ask<KeptTrack>(
          { type: "keep", source, file, rate, guides },
          [],
          (part) => {
            // Si resulta que tiene dos canales empieza de nuevo: la barra no vuelve para atrás.
            const { part: before } = progress[index] as TrackProgress;
            if (part - before >= 0.01) change({ part });
          },
        );
        if (result.peak < SILENCE) throw new MediaError("unknown", null, EMPTY);
        const { damaged, small } = result;
        const outline = pack(result.outline);
        kept.set(index, {
          track: { id: `${index}`, file, name: names[index] as string, kind, damaged },
          outline,
        });
        if (kind === "click") sums.click.add(small);
        if (kind === "guide") {
          sums.guide.add(small);
          together ||= hasClick(path);
        }
        if (played(kind)) sums.band.add(small);
        if (played(kind) && kind !== "drums") sums.harmony.add(small);
        change({ part: 1, outline });
      } catch (error) {
        if (!(error instanceof MediaError) || STOPPERS.has(error.problem)) throw error;
        await removeFile(file);
        change({ part: 1, left: reasonOf(error) });
      }
    });

    const order = [...kept.keys()].sort((a, b) => a - b);
    if (order.length === 0) throw new NothingToPlay();
    const tracks = switchedOn(order.map((index) => (kept.get(index) as Kept).track));
    const outlines = order.map((index) => (kept.get(index) as Kept).outline);

    report("listening");
    const { click, guide, band, harmony } = sums;
    const listen = (lists: readonly Sum[], together = false) =>
      team.run((media) =>
        media.ask<Heard>({ type: "listen", rate, together, lists: lists.map((sum) => sum.total) }),
      );
    const none = new Sum();
    let heard =
      together && click.total.length === 0
        ? await listen([guide, none, none, harmony], true)
        : await listen([click, guide, none, harmony]);
    if (needsBand(heard)) {
      const { tempo } = await listen([none, none, band, none]);
      heard = { ...heard, tempo };
    }
    const added = Date.now();
    const left = progress.flatMap(({ name, left }) => (left ? [{ name, reason: left }] : []));
    const about = { id, added, label, sampleRate: rate, tracks, left };
    const recording = compose({ ...about, outlines, heard });
    signal?.throwIfAborted();
    await addSong(recording, outlines);
    return recording;
  } catch (error) {
    team.stop();
    await sweep();
    signal?.throwIfAborted();
    throw error;
  } finally {
    team.stop();
  }
}

interface KeptTrack {
  frames: number;
  damaged: boolean;
  peak: number;
  outline: Float32Array;
  small: Float32Array;
}
interface Kept {
  track: Omit<Track, "on">;
  outline: Uint8Array;
}

/** Varias pistas sumadas en una sola lista, para escucharlas juntas sin tenerlas todas en la memoria. */
class Sum {
  total = new Float32Array(0);

  add(samples: Float32Array) {
    const before = this.total;
    if (samples.length > before.length) {
      this.total = new Float32Array(samples.length);
      this.total.set(before);
    }
    const { total } = this;
    for (let n = 0; n < samples.length; n++) (total[n] as number) += samples[n] as number;
  }
}

/** Los hilos que leen las pistas. Se prenden a medida que hacen falta. */
class Team {
  readonly #signal: AbortSignal | undefined;
  readonly #media: Media[] = [];
  readonly #leave = () => this.stop();
  #stopped = false;

  constructor(signal: AbortSignal | undefined) {
    this.#signal = signal;
    signal?.addEventListener("abort", this.#leave, { once: true });
  }

  async #member(index: number): Promise<Media> {
    const media = this.#media[index] ?? (await Media.start());
    if (this.#stopped) {
      // Se canceló mientras se prendía.
      media.stop();
      this.#signal?.throwIfAborted();
      throw new Error("la carga se frenó");
    }
    this.#media[index] = media;
    return media;
  }

  async run<T>(work: (media: Media) => Promise<T>): Promise<T> {
    return work(await this.#member(0));
  }

  /** Reparte las tareas. Con el primer error que no tiene arreglo, frena a todos. */
  async each(tasks: readonly number[], work: (media: Media, task: number) => Promise<void>) {
    const waiting = [...tasks];
    // Queda libre uno para la pantalla.
    const cores = navigator.hardwareConcurrency || 2;
    const size = Math.min(tasks.length, Math.max(1, cores - 1), 4);
    const help = async (_: unknown, index: number) => {
      const media = await this.#member(index);
      // A un hilo frenado no se le puede pedir nada más: no contesta nunca.
      while (!this.#stopped && waiting.length > 0) await work(media, waiting.shift() as number);
    };
    try {
      await Promise.all(Array.from({ length: size }, help));
      this.#signal?.throwIfAborted();
    } catch (error) {
      this.stop();
      throw error;
    }
  }

  stop() {
    this.#stopped = true;
    this.#signal?.removeEventListener("abort", this.#leave);
    for (const media of this.#media.splice(0)) media.stop();
  }
}

/** Las más pesadas primero: así ningún hilo se queda solo al final con la más larga. */
const bySize = (tracks: readonly Loose[]) =>
  tracks
    .map(({ source }, index) => ({ index, size: source.unpacked ?? source.blob.size }))
    .sort((a, b) => b.size - a.size)
    .map(({ index }) => index);

const CLICK = /(^|[^a-z])(clic|clik|metron|claqueta)/i;
const GUIDE = /(^|[^a-z])(gu[ií]a|guide|cues?([^a-z]|$)|vo[zx]|voice|vocal)/i;
const base = (path: string) => path.slice(path.lastIndexOf("/") + 1).normalize("NFC");
/** Algunas traen el click y la voz en un solo archivo. */
const hasClick = (path: string) => CLICK.test(base(path));
const isBoth = (path: string) => hasClick(path) && GUIDE.test(base(path));

/** De qué familia es cada una. Si el nombre no dice nada, puede decirlo su carpeta. */
async function kindsOf(team: Team, paths: readonly string[], song: string): Promise<string[]> {
  const ask = (files: readonly string[]) =>
    team.run((media) => media.ask<(string | null)[]>({ type: "families", files, song }));
  const byName = await ask(paths);
  const byFolder = await ask(paths.map((path) => path.split("/").at(-2) ?? ""));
  return paths.map((path, index) =>
    isBoth(path) ? "guide" : (byName[index] ?? byFolder[index] ?? "other"),
  );
}

/** Las frecuencias que cualquier equipo puede tocar. */
const RATES = [44_100, 48_000] as const;

/** A qué frecuencia va la canción, para convertir lo menos posible, y cuánto ocupa sin comprimir. */
async function measure(media: Media, tracks: readonly Loose[]) {
  const votes = new Map<number, number>();
  let seconds = 0;
  const probe = (source: Incoming, whole: boolean) =>
    media.ask<{ rate: number; frames: number | null }>({ type: "probe", source, whole });
  for (const { source } of tracks) {
    // Con el principio casi siempre alcanza. Lo que no se pueda leer se va a saber después.
    const info = await probe(source, false).catch(() => null);
    if (!info) continue;
    const rate =
      RATES.find((one) => info.rate % one === 0) ?? (info.rate % 11_025 ? 48_000 : 44_100);
    votes.set(rate, (votes.get(rate) ?? 0) + 1);
    seconds += (info.frames ?? 0) / info.rate;
  }
  const [rate] = [...votes].sort(([, a], [, b]) => b - a)[0] ?? [];
  if (rate === undefined) {
    // Algunos lo dicen recién al final, y comprimidos no se los puede mirar por partes: se abre uno.
    const [shortest] = tracks.toSorted((a, b) => a.source.blob.size - b.source.blob.size);
    const info = shortest && (await probe(shortest.source, true).catch(() => null));
    return { rate: info?.rate === 48_000 ? 48_000 : RATES[0], bytes: 0 };
  }
  return { rate, bytes: seconds * rate * 4 };
}

/** Es mejor saberlo ahora que después de esperar unos minutos. `bytes` es lo que ocupa sin comprimir. */
async function checkRoom(bytes: number, aside: number) {
  const { quota, usage } = (await navigator.storage.estimate?.().catch(() => null)) ?? {};
  if (quota === undefined || usage === undefined) return;
  if (quota - usage < bytes * SMALLEST + aside) {
    throw new NoRoom(Math.ceil((bytes * 0.5 + aside) / 1e6));
  }
}
