import type { MediaReply, MediaRequest, Problem } from "./media.worker";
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

let compiled: Promise<WebAssembly.Module> | null = null;

/** El módulo se compila una sola vez y lo comparten todos los hilos. */
function compile(): Promise<WebAssembly.Module> {
  compiled ??= fetch(wasmUrl).then((response) => {
    if (!response.ok) throw new Error(`no se pudo descargar el lector (${response.status})`);
    return WebAssembly.compileStreaming(response);
  });
  compiled.catch(() => {
    compiled = null;
  });
  return compiled;
}

/** Un hilo aparte que lee y guarda pistas. */
export class Media {
  readonly #worker = new MediaWorker();
  readonly #waiting = new Map<
    number,
    { resolve(result: unknown): void; reject(error: Error): void }
  >();
  #next = 0;

  private constructor() {
    this.#worker.onmessage = ({ data }: MessageEvent<MediaReply>) => {
      const call = this.#waiting.get(data.id);
      this.#waiting.delete(data.id);
      if ("problem" in data) {
        call?.reject(new MediaError(data.problem, data.stem, data.detail));
      } else {
        call?.resolve(data.result);
      }
    };
    this.#worker.onerror = (event) => {
      this.#abandon(event.message || "el lector se detuvo");
    };
  }

  static async start(): Promise<Media> {
    const module = await compile();
    const media = new Media();
    await media.ask({ type: "load", module });
    return media;
  }

  ask<T = void>(request: MediaRequest, handOver: Transferable[] = []): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      const id = this.#next++;
      this.#waiting.set(id, { resolve: (result) => resolve(result as T), reject });
      this.#worker.postMessage({ ...request, id }, handOver);
    });
  }

  stop() {
    this.#worker.terminate();
    this.#abandon("cerrado");
  }

  #abandon(detail: string) {
    for (const call of this.#waiting.values()) {
      call.reject(new MediaError("unknown", null, detail));
    }
    this.#waiting.clear();
  }
}
