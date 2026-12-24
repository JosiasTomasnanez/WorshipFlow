import { Media } from "../audio/media";
import { isComplete, removeFile, removeOthers } from "../audio/storage";
import mediaUrl from "../audio/wasm/media.wasm?url";
import type { Song } from "./demo";

const PREFIX = "demo-";
/** Cambia sola cuando cambia el sintetizador, así nunca suena una versión vieja. */
const VERSION = `${/[^/]*$/.exec(mediaUrl.replace(/\W+/g, "-"))?.[0] ?? ""}.flac`;

const fileName = (song: Song, stem: number) => `${PREFIX}${song.sections.length}-${stem}${VERSION}`;

export interface PrepareOptions {
  /** Hacerla de nuevo aunque ya esté, para medir cuánto tarda. */
  fresh?: boolean;
  onProgress?(done: number, total: number): void;
  signal?: AbortSignal;
  /** De a una, sin apuro: hay otra canción sonando. */
  aside?: boolean;
}

/**
 * Genera las pistas de la canción de ejemplo y devuelve los nombres de los archivos. De a uno: con la
 * app abierta en dos ventanas, la segunda espera y las encuentra hechas.
 */
export const prepareDemo = (song: Song, options: PrepareOptions = {}): Promise<string[]> =>
  navigator.locks.request("preparar", options.signal ? { signal: options.signal } : {}, () =>
    prepare(song, options),
  );

async function prepare(song: Song, options: PrepareOptions): Promise<string[]> {
  const { fresh, onProgress, signal, aside } = options;
  await removeOthers(PREFIX, (name) => name.endsWith(VERSION));
  const files = song.stems.map((_, stem) => fileName(song, stem));
  const missing: number[] = [];
  for (const [stem, file] of files.entries()) {
    if (fresh) await removeFile(file);
    if (!(await isComplete(file))) missing.push(stem);
  }
  let done = files.length - missing.length;
  onProgress?.(done, files.length);

  const team: Media[] = [];
  const problems: unknown[] = [];
  /** Frena todo: después de un error nadie puede seguir trabajando, ni avisando que avanza. */
  const halt = (reason: unknown) => {
    problems.push(reason);
    missing.length = 0;
    for (const media of team) media.stop();
  };
  const onAbort = () => halt(signal?.reason);
  if (signal?.aborted) onAbort();
  signal?.addEventListener("abort", onAbort, { once: true });

  const help = async () => {
    try {
      const media = await Media.start();
      team.push(media);
      for (let stem = missing.shift(); stem !== undefined; stem = missing.shift()) {
        const file = files[stem] as string;
        await media.ask({ type: "renderDemo", stem, short: song.sections.length <= 4, file });
        if (problems.length > 0) return;
        onProgress?.(++done, files.length);
      }
    } catch (error) {
      halt(error);
    }
  };
  // Varios hilos a la vez, pero dejando libre uno para la pantalla.
  const cores = navigator.hardwareConcurrency || 2;
  const helpers = Math.min(missing.length, aside ? 1 : Math.max(1, cores - 1), 4);
  await Promise.all(Array.from({ length: helpers }, help));

  signal?.removeEventListener("abort", onAbort);
  for (const media of team) media.stop();
  if (problems.length > 0) {
    // Lo que quedó a medio hacer ocupa un lugar que quizás era justo lo que faltaba.
    for (const file of files) if (!(await isComplete(file))) await removeFile(file);
    throw problems[0];
  }
  return files;
}
