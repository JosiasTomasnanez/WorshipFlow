import { MediaHost, type MediaProblem, type OpenFile, StemError } from "./media-host";
import { type SharedBuffers, WAKE, words } from "./protocol";
import { Sender } from "./relay";
import { openFile, StorageError, type StorageProblem, storageError } from "./storage";

export type Problem = MediaProblem | StorageProblem | "unknown";

/** Lo que se le puede pedir a este hilo. */
export type MediaRequest =
  | { type: "load"; module: WebAssembly.Module }
  | {
      type: "play";
      files: readonly string[];
      order: Int32Array;
      buffers: SharedBuffers;
      /** Por dónde hablar con el motor, si no se puede compartir memoria. */
      relay?: MessagePort | undefined;
    }
  | { type: "renderDemo"; stem: number; short: boolean; file: string }
  | { type: "close" };

export type MediaReply =
  | { id: number; result: unknown }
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

async function openAll(names: readonly string[], create: boolean): Promise<OpenFile[]> {
  const opened: OpenFile[] = [];
  try {
    for (const name of names) opened.push(await openFile(name, create));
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

async function handle(request: MediaRequest): Promise<unknown> {
  switch (request.type) {
    case "load":
      wasm = request.module;
      return;
    case "play": {
      close();
      const { buffers, relay } = request;
      const files = await openAll(request.files, false);
      try {
        const sender = relay && new Sender(relay, buffers);
        const host = new MediaHost(wasm, files, buffers, sender);
        host.open(request.order);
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
  }
}

self.onmessage = async ({ data }: MessageEvent<MediaRequest & { id: number }>) => {
  const { id } = data;
  let reply: MediaReply;
  try {
    reply = { id, result: await handle(data) };
  } catch (error) {
    const known = error instanceof StemError || error instanceof StorageError;
    reply = {
      id,
      problem: known ? error.problem : "unknown",
      stem: known ? error.stem : null,
      detail: String(error),
    };
  }
  self.postMessage(reply);
};
