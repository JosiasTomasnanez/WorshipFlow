import { isComplete, removeFile, removeOthers } from "../audio/storage";
import { Team } from "../audio/team";
import mediaUrl from "../audio/wasm/media.wasm?url";
import type { Song } from "./demo";

const PREFIX = "demo-";
/** Cambia sola cuando cambia el sintetizador, así nunca suena una versión vieja. */
const VERSION = `${/[^/]*$/.exec(mediaUrl.replace(/\W+/g, "-"))?.[0] ?? ""}.flac`;

/** Cómo se llaman sus archivos en este equipo, estén o no. */
export const demoFiles = (song: Song) =>
  song.stems.map((_, stem) => `${PREFIX}${song.sections.length}-${stem}${VERSION}`);

/** De a una por vez: con la app abierta en dos ventanas, la segunda espera y encuentra todo hecho. */
export const preparing = <T>(signal: AbortSignal | undefined, work: () => Promise<T>): Promise<T> =>
  navigator.locks.request("preparar", signal ? { signal } : {}, work);

export interface PrepareOptions {
  /** Hacerla de nuevo aunque ya esté, para medir cuánto tarda. */
  fresh?: boolean;
  onProgress?(done: number, total: number): void;
  signal?: AbortSignal | undefined;
  /** De a una, sin apuro: hay otra canción sonando. */
  aside?: boolean | undefined;
}

/** Genera las pistas de la canción de ejemplo y devuelve los nombres de los archivos. */
export const prepareDemo = (song: Song, options: PrepareOptions = {}): Promise<string[]> =>
  preparing(options.signal, () => prepare(song, options));

async function prepare(song: Song, options: PrepareOptions): Promise<string[]> {
  const { fresh, onProgress, signal, aside } = options;
  await removeOthers(PREFIX, (name) => name.endsWith(VERSION));
  const files = demoFiles(song);
  const missing: number[] = [];
  for (const [stem, file] of files.entries()) {
    if (fresh) await removeFile(file);
    if (!(await isComplete(file))) missing.push(stem);
  }
  let done = files.length - missing.length;
  onProgress?.(done, files.length);

  const team = new Team(signal, aside ? 1 : undefined);
  try {
    await team.each(missing, async (media, stem) => {
      const file = files[stem] as string;
      await media.ask({ type: "renderDemo", stem, short: song.sections.length <= 4, file });
      onProgress?.(++done, files.length);
    });
  } catch (error) {
    // Lo que quedó a medio hacer ocupa un lugar que quizás era justo lo que faltaba.
    for (const file of files) if (!(await isComplete(file))) await removeFile(file);
    throw error;
  } finally {
    team.stop();
  }
  return files;
}
