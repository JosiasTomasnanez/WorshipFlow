import { MediaHost, type MediaProblem, type OpenFile, StemError } from "./media-host";
import { type SharedBuffers, WAKE, words } from "./protocol";
import { openFile, StorageError, type StorageProblem } from "./storage";

export type Problem = MediaProblem | StorageProblem | "unknown";

/** Lo que se le puede pedir a este hilo. */
export type MediaRequest =
  | { type: "load"; module: WebAssembly.Module }
  | { type: "play"; files: readonly string[]; order: Int32Array; buffers: SharedBuffers }
  | { type: "renderDemo"; stem: number; short: boolean; file: string }
  | { type: "failedStems" }
  | { type: "close" };

export type MediaReply =
  | { id: number; result: unknown }
  | { id: number; problem: Problem; stem: number | null; detail: string };

/** Cuánto se trabaja sin mirar si llegó un mensaje, en milisegundos. */
const SHIFT = 25;
/** Con todo lleno, cada cuánto se mira igual si hay lugar. El motor avisa cuando hay apuro. */
const NAP = 25;

let wasm: WebAssembly.Module;
let playing: { host: MediaHost; files: OpenFile[] } | null = null;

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

async function feed(session: NonNullable<typeof playing>, buffers: SharedBuffers) {
  const control = words(buffers);
  while (playing === session) {
    const seen = Atomics.load(control, WAKE);
    const until = performance.now() + SHIFT;
    let busy = true;
    while (busy && performance.now() < until) busy = session.host.step();
    if (!busy) Atomics.wait(control, WAKE, seen, NAP);
    await breathe();
  }
}

function close() {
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
      const files = await openAll(request.files, false);
      try {
        const host = new MediaHost(wasm, files, request.buffers);
        host.open(request.order);
        playing = { host, files };
      } catch (error) {
        for (const file of files) file.close();
        throw error;
      }
      void feed(playing, request.buffers);
      return;
    }
    case "renderDemo": {
      const files = await openAll([request.file], true);
      try {
        const frames = new MediaHost(wasm, files).renderDemo(request.stem, request.short);
        for (const file of files) file.flush();
        return frames;
      } finally {
        for (const file of files) file.close();
      }
    }
    case "failedStems":
      return playing?.host.failedStems() ?? [];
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
