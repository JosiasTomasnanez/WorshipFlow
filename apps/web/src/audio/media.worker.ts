import { crc32 } from "./crc";
import { DownloadError, downloadWhole } from "./download";
import {
  BLOCK,
  bring,
  type Incoming,
  inMemory,
  openIncoming,
  openShared,
  type Summed,
} from "./incoming";
import {
  type BandScore,
  type BandTrack,
  IntakeError,
  type Joining,
  MediaHost,
  type MediaProblem,
  type Moment,
  type OpenFile,
  type Recorded,
  StemError,
} from "./media-host";
import { type SharedBuffers, WAKE, words } from "./protocol";
import { Sender } from "./relay";
import { openFile, RELEASE, StorageError, type StorageProblem, storageError } from "./storage";
import instrumentsUrl from "./wasm/instruments.bin?url";
import splitUrl from "./wasm/split-net.bin?url";
import wordsUrl from "./wasm/words.bin?url";

/** `offline` es que falta una parte de la app, y no se pudo bajar. */
export type Problem = MediaProblem | StorageProblem | "offline" | "unknown";

/** Lo que se le puede pedir a este hilo. */
export type MediaRequest =
  | { type: "load"; module: WebAssembly.Module }
  | {
      type: "play";
      files: readonly string[];
      order: Int32Array;
      /** Tocar igual con las pistas que sirvan, porque no hay de dónde conseguir las otras. */
      anyway: boolean;
      buffers: SharedBuffers;
      /** Por dónde hablar con el motor, si no se puede compartir memoria. */
      relay?: MessagePort | undefined;
    }
  | { type: "renderDemo"; stem: number; short: boolean; file: string }
  | { type: "close" }
  // Para cargar una canción.
  | { type: "families"; files: readonly string[]; song: string | null }
  | { type: "probe"; source: Incoming; whole: boolean }
  | { type: "keep"; source: Incoming; file: string; rate: number; guides: boolean }
  | { type: "small"; file: string; guides: boolean }
  | { type: "piece"; file: string; from: number; frames: number }
  | { type: "listen"; rate: number; together: boolean; lists: readonly Float32Array[] }
  | { type: "names"; rate: number; said: readonly (readonly Moment[])[]; voice: Float32Array }
  // Para rehacerla en otro tono o a otro tempo.
  | { type: "cuts"; files: readonly string[]; speed: number }
  | {
      type: "change";
      file: string;
      to: string;
      semitones: number;
      speed: number;
      has: Recorded;
    }
  // Para armarla con sus acordes.
  | { type: "band"; score: BandScore; track: BandTrack; file: string }
  // Para unir partes de varias.
  | ({ type: "join"; files: readonly string[]; file: string } & Joining)
  // Para separar una que vino entera.
  | { type: "looks"; file: string }
  | { type: "hear"; file: string; which: number; notes: string }
  | { type: "share"; file: string; notes: readonly string[]; to: readonly string[] }
  // Para llevarla a otro equipo.
  | { type: "sum"; file: string }
  | { type: "bring"; source: Incoming; file: string };

export type MediaReply =
  | { id: number; result: unknown }
  /** Cuánto va de un pedido largo, de 0 a 1. */
  | { id: number; part: number }
  | { id: number; problem: Problem; stem: number | null; detail: string };

/** Lo que cuenta sin que se le pregunte, mientras se toca. */
export type MediaNews =
  /** Todas las pistas que hasta ahora no se pudieron leer, enteras o en parte. */
  | { news: "unreadable"; stems: number[] }
  /** Dejó de trabajar. Quedan unos segundos de audio guardado. */
  | { news: "stopped"; detail: string };

/** Cuánto se trabaja sin mirar si llegó un mensaje, en milisegundos. */
const SHIFT = 25;
/** Con todo lleno, cada cuánto se mira igual si hay lugar. El motor avisa cuando hay apuro. */
const NAP = 25;
/** Cada cuánto se fija si hay pistas que no se pudieron leer. */
const INSPECTION = 500;

let wasm: WebAssembly.Module;
let playing: { host: MediaHost; files: OpenFile[]; sender?: Sender | undefined } | null = null;

const channel = new MessageChannel();
/** Deja pasar los mensajes pendientes. Un `setTimeout` tardaría más. */
const breathe = () =>
  new Promise<void>((resolve) => {
    channel.port1.onmessage = () => resolve();
    channel.port2.postMessage(null);
  });

/** Ocupa el lugar de una pista que ya no está: así las demás siguen siendo las mismas. */
const GONE: OpenFile = {
  getSize: () => 0,
  read: () => 0,
  write: () => 0,
  flush() {},
  close() {},
};

/** Con `anyway`, la que falte no frena a las demás. */
async function openAll(
  names: readonly string[],
  create: boolean,
  anyway = false,
): Promise<OpenFile[]> {
  const opened: OpenFile[] = [];
  const instead = (error: unknown) => {
    if (anyway && error instanceof StorageError && error.problem === "missing") return GONE;
    throw error;
  };
  try {
    for (const name of names) opened.push(await openFile(name, create).catch(instead));
    return opened;
  } catch (error) {
    for (const file of opened) file.close();
    throw error instanceof StorageError ? error.at(opened.length) : error;
  }
}

const tell = (news: MediaNews) => self.postMessage(news);

async function feed(session: NonNullable<typeof playing>, buffers: SharedBuffers) {
  const control = words(buffers);
  const { host, sender } = session;
  let unreadable = 0;
  let inspected = performance.now();
  while (playing === session) {
    if (performance.now() - inspected > INSPECTION) {
      inspected = performance.now();
      const stems = host.failedStems();
      if (stems.length > unreadable) tell({ news: "unreadable", stems });
      unreadable = stems.length;
    }
    if (sender) {
      // De a un paso: lo que pide el motor llega como mensaje, y para verlo hay que soltar el hilo.
      if (!sender.free || !host.step()) await sender.news(NAP);
    } else {
      const seen = Atomics.load(control, WAKE);
      const until = performance.now() + SHIFT;
      let busy = true;
      while (busy && performance.now() < until) busy = host.step();
      if (!busy) Atomics.wait(control, WAKE, seen, NAP);
    }
    await breathe();
  }
}

function close() {
  playing?.sender?.close();
  for (const file of playing?.files ?? []) file.close();
  playing = null;
}

/** Los instrumentos de la banda, y con lo que se entienden las palabras o se separa una canción. Se bajan una vez y sirven para todo. */
const brought = new Map<string, Promise<Uint8Array>>();
function bringOnce(url: string) {
  const known = brought.get(url) ?? downloadWhole(url);
  brought.set(url, known);
  // Si no se pudo, la próxima vez se prueba de nuevo.
  known.catch(() => brought.delete(url));
  return known;
}

/**
 * El que escucha una canción para separarla, con lo que hace falta ya leído. Es siempre el mismo: necesita unos 200 MB, y
 * si fuera otro en cada mirada, el navegador tardaría en soltar los de antes y el celu se quedaría sin memoria.
 */
let listener: MediaHost | null = null;

/** Trabaja con archivos que se cierran al terminar, salga como salga. */
async function using<T>(
  files: readonly OpenFile[],
  work: (host: MediaHost) => T,
  host = new MediaHost(wasm, files),
): Promise<T> {
  try {
    return work(host);
  } catch (error) {
    throw host.refusal ? storageError(host.refusal) : error;
  } finally {
    for (const file of files) file.close();
  }
}

async function handle(request: MediaRequest, id: number): Promise<unknown> {
  const onProgress = (part: number) => self.postMessage({ id, part } satisfies MediaReply);
  switch (request.type) {
    case "load":
      wasm = request.module;
      return;
    case "play": {
      close();
      const { anyway, buffers, relay } = request;
      const files = await openAll(request.files, false, anyway);
      try {
        const sender = relay && new Sender(relay, buffers);
        const host = new MediaHost(wasm, files, buffers, sender);
        host.open(request.order, anyway);
        // Con todas mudas no hay nada que tocar.
        const [first, ...others] = host.failedStems();
        if (first !== undefined && others.length === files.length - 1) {
          throw new StemError(first, "unreadable");
        }
        if (first !== undefined) tell({ news: "unreadable", stems: [first, ...others] });
        playing = { host, files, sender };
      } catch (error) {
        for (const file of files) file.close();
        throw error;
      }
      const session = playing;
      feed(session, buffers).catch((error: unknown) => {
        if (playing !== session) return;
        close();
        tell({ news: "stopped", detail: String(error) });
      });
      return;
    }
    case "renderDemo": {
      const files = await openAll([request.file], true);
      const host = new MediaHost(wasm, files);
      try {
        const frames = host.renderDemo(request.stem, request.short);
        for (const file of files) file.flush();
        return frames;
      } catch (error) {
        throw host.refusal ? storageError(host.refusal).at(request.stem) : error;
      } finally {
        for (const file of files) file.close();
      }
    }
    case "close":
      return close();
    case "families": {
      const { files, song } = request;
      return new MediaHost(wasm, []).intake("families", { files, song });
    }
    case "probe": {
      const file = await openIncoming(request.source, { whole: request.whole });
      return using([file], (host) => host.intake("probe", {}));
    }
    case "keep": {
      const { source, file, rate, guides } = request;
      const from = await openIncoming(source, { whole: true, near: file });
      const [to] = await openAll([file], true).catch((error) => {
        from.close();
        throw error;
      });
      return using([from, to as OpenFile], (host) => {
        host.onProgress = onProgress;
        const kept = host.intake("keep", { rate, guides });
        to?.flush();
        return { ...kept, outline: host.list(0), small: host.list(1) };
      });
    }
    case "small":
      return using([await openShared(request.file)], (host) => {
        host.intake("small", { guides: request.guides });
        return host.list(1);
      });
    case "piece":
      return using(await openAll([request.file], false), (host) => {
        host.intake("piece", { from: request.from, frames: request.frames });
        return host.list(1);
      });
    case "listen": {
      const { rate, together, lists } = request;
      return new MediaHost(wasm, []).intake("listen", { rate, together }, lists);
    }
    case "names": {
      const { rate, said, voice } = request;
      return using([inMemory(await bringOnce(wordsUrl))], (host) => {
        host.onProgress = onProgress;
        return host.intake("names", { rate, said }, [voice]);
      });
    }
    case "cuts": {
      const { files: names, speed } = request;
      // La que falte no marca nada, y las demás sí.
      const files = await Promise.all(names.map((name) => openShared(name).catch(() => GONE)));
      return using(files, (host) => {
        host.onProgress = onProgress;
        return host.intake("cuts", { files: files.length, speed });
      });
    }
    case "change": {
      const { file, to, semitones, speed, has } = request;
      const from = await openShared(file);
      const target = await openFile(to, true);
      return using([from, target], (host) => {
        host.onProgress = onProgress;
        host.intake("change", { semitones, speed, has });
        target.flush();
      });
    }
    case "band": {
      const { score, track, file } = request;
      const from = inMemory(await bringOnce(instrumentsUrl));
      const target = await openFile(file, true);
      return using([from, target], (host) => {
        host.onProgress = onProgress;
        const played = host.intake("band", { score, track });
        target.flush();
        return { ...played, outline: host.list(0) };
      });
    }
    case "join": {
      const { files, file, rate, frames, pieces } = request;
      // De la que falte queda silencio, y las demás suenan.
      const from = await Promise.all(files.map((name) => openShared(name).catch(() => GONE)));
      const target = await openFile(file, true).catch((error) => {
        for (const one of from) one.close();
        throw error;
      });
      return using([...from, target], (host) => {
        host.onProgress = onProgress;
        const joined = host.intake("join", { files: files.length, rate, frames, pieces });
        target.flush();
        return { ...joined, outline: host.list(0) };
      });
    }
    case "looks":
      return using([await openShared(request.file)], (host) => host.intake("looks", {}));
    case "hear": {
      const { file, which, notes } = request;
      const known = inMemory(listener ? new Uint8Array() : await bringOnce(splitUrl));
      const from = await openShared(file);
      // Lo puede estar soltando un hilo al que recién se frenó.
      const to = await openFile(notes, true, RELEASE).catch((error) => {
        from.close();
        throw error;
      });
      const host = listener ?? new MediaHost(wasm, []);
      listener = null;
      host.turnTo([from, known, to]);
      await using(
        [from, known, to],
        () => {
          host.onProgress = onProgress;
          host.intake("hear", { which });
          to.flush();
        },
        host,
      );
      // Si algo falló, la próxima vez se empieza con otro.
      listener = host;
      brought.delete(splitUrl);
      return;
    }
    case "share": {
      const { file, notes, to } = request;
      const from = await Promise.all([file, ...notes].map((name) => openShared(name)));
      const targets = await openAll(to, true).catch((error) => {
        for (const one of from) one.close();
        throw error;
      });
      return using([...from, ...targets], (host) => {
        host.onProgress = onProgress;
        const shared = host.intake("share", { looks: notes.length });
        for (const target of targets) target.flush();
        return { ...shared, outlines: targets.map((_, part) => host.list(part)) };
      });
    }
    case "sum": {
      const file = await openShared(request.file);
      const size = file.getSize();
      const block = new Uint8Array(BLOCK);
      let crc = 0;
      for (let at = 0; at < size; ) {
        const read = file.read(block, { at });
        if (read === 0) throw new StorageError("missing", null, "se cortó");
        crc = crc32(block.subarray(0, read), crc);
        at += read;
        onProgress(at / size);
      }
      return { size, crc } satisfies Summed;
    }
    case "bring":
      return bring(request.source, request.file, onProgress);
  }
}

/** Las listas largas se entregan en vez de copiarse. */
const lists = (result: unknown): Transferable[] =>
  [result, ...Object.values(result ?? {})]
    .filter((value) => value instanceof Float32Array)
    .map(({ buffer }) => buffer as ArrayBuffer);

function failure(id: number, error: unknown): MediaReply {
  const detail = String(error);
  if (error instanceof StemError || error instanceof StorageError) {
    return { id, problem: error.problem, stem: error.stem, detail };
  }
  if (error instanceof IntakeError && error.problem !== "unwritable") {
    return { id, problem: error.problem, stem: null, detail };
  }
  const problem = error instanceof DownloadError ? "offline" : "unknown";
  return { id, problem, stem: null, detail };
}

self.onmessage = async ({ data }: MessageEvent<MediaRequest & { id: number }>) => {
  const { id } = data;
  try {
    const result = await handle(data, id);
    self.postMessage({ id, result } satisfies MediaReply, { transfer: lists(result) });
  } catch (error) {
    self.postMessage(failure(id, error));
  }
};
