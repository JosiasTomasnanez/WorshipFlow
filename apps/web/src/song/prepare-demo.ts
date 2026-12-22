import { Media } from "../audio/media";
import { fileSize, removeFile } from "../audio/storage";
import mediaUrl from "../audio/wasm/media.wasm?url";
import type { Song } from "./demo";

/** Cambia sola cuando cambia el sintetizador, así nunca suena una versión vieja. */
const VERSION = /[^/]*$/.exec(mediaUrl.replace(/\W+/g, "-"))?.[0] ?? "";

const fileName = (song: Song, stem: number) =>
  `demo-${song.sections.length}-${stem}${VERSION}.flac`;

export interface PrepareOptions {
  /** Hacerla de nuevo aunque ya esté, para medir cuánto tarda. */
  fresh?: boolean;
  onProgress?(done: number, total: number): void;
  signal?: AbortSignal;
}

/** Genera las pistas de la canción de ejemplo y devuelve los nombres de los archivos. */
export async function prepareDemo(song: Song, options: PrepareOptions = {}): Promise<string[]> {
  const files = song.stems.map((_, stem) => fileName(song, stem));
  const missing: number[] = [];
  for (const [stem, file] of files.entries()) {
    if (options.fresh) await removeFile(file);
    if (options.fresh || !(await fileSize(file))) missing.push(stem);
  }
  let done = files.length - missing.length;
  options.onProgress?.(done, files.length);

  // Varios hilos a la vez, pero dejando libre uno para la pantalla.
  const helpers = Math.min(
    missing.length,
    Math.max(1, (navigator.hardwareConcurrency || 2) - 1),
    4,
  );
  await Promise.all(
    Array.from({ length: helpers }, async () => {
      const media = await Media.start();
      try {
        for (let stem = missing.shift(); stem !== undefined; stem = missing.shift()) {
          options.signal?.throwIfAborted();
          const file = files[stem] as string;
          try {
            await media.ask({
              type: "renderDemo",
              stem,
              short: song.sections.length <= 4,
              file,
            });
          } catch (error) {
            // Un archivo a medio hacer parecería listo la próxima vez.
            await removeFile(file);
            throw error;
          }
          options.onProgress?.(++done, files.length);
        }
      } finally {
        media.stop();
      }
    }),
  );
  return files;
}
