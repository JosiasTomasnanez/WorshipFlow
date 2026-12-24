import { download, within } from "./download";
import type { MediaNews, MediaReply, MediaRequest, Problem } from "./media.worker";
import MediaWorker from "./media.worker?worker";
import wasmUrl from "./wasm/media.wasm?url";

/** Algo falló al leer o guardar pistas. `stem` dice en cuál, si se sabe. */
export class MediaError extends Error {
  readonly problem: Problem;
  readonly stem: number | null;

  constructor(problem: Problem, stem: number | null, detail: string) {
    super(detail);
    this.problem = problem;
    this.stem = stem;
  }
}

const STOPPED = "cerrado";

let compiled: Promise<WebAssembly.Module> | null = null;

/** El módulo se compila una sola vez y lo comparten todos los hilos. */
function compile(): Promise<WebAssembly.Module> {
  compiled ??= download(wasmUrl, (response) => WebAssembly.compileStreaming(response));
  compiled.catch(() => {
    compiled = null;
  });
  return compiled;
}

/** Un hilo aparte que lee y guarda pistas. */
export class Media {
  /** Lo que cuenta mientras se toca. */
  onNews: ((news: MediaNews) => void) | null = null;
  readonly #worker = new MediaWorker();
  readonly #waiting = new Map<
    number,
    {
      resolve(result: unknown): void;
      reject(error: Error): void;
      onProgress?: ((part: number) => void) | undefined;
    }
  >();
  #next = 0;
  #stopped = false;

  private constructor() {
    this.#worker.onmessage = ({ data }: MessageEvent<MediaReply | MediaNews>) => {
      if ("news" in data) {
        this.onNews?.(data);
        return;
      }
      const call = this.#waiting.get(data.id);
      if ("part" in data) {
        call?.onProgress?.(data.part);
        return;
      }
      this.#waiting.delete(data.id);
      if ("problem" in data) {
        call?.reject(new MediaError(data.problem, data.stem, data.detail));
      } else {
        call?.resolve(data.result);
      }
    };
    this.#worker.onerror = (event) => {
      const detail = event.message || "el lector se detuvo";
      this.#abandon(detail);
      this.onNews?.({ news: "stopped", detail });
    };
  }

  static async start(): Promise<Media> {
    const module = await compile();
    const media = new Media();
    try {
      await within(media.ask({ type: "load", module }));
    } catch (error) {
      media.stop();
      throw error;
    }
    return media;
  }

  ask<T = void>(
    request: MediaRequest,
    handOver: Transferable[] = [],
    onProgress?: (part: number) => void,
  ): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      // Un hilo frenado no contesta nunca, y el que pregunta se quedaría esperando.
      if (this.#stopped) return reject(new MediaError("unknown", null, STOPPED));
      const id = this.#next++;
      this.#waiting.set(id, { resolve: (result) => resolve(result as T), reject, onProgress });
      this.#worker.postMessage({ ...request, id }, handOver);
    });
  }

  stop() {
    this.#stopped = true;
    this.#worker.terminate();
    this.#abandon(STOPPED);
  }

  #abandon(detail: string) {
    for (const call of this.#waiting.values()) {
      call.reject(new MediaError("unknown", null, detail));
    }
    this.#waiting.clear();
  }
}
