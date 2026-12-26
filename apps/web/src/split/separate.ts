import { Explained } from "../audio/explain";
import { TEMPORARY } from "../audio/incoming";
import type { Split } from "../audio/media-host";
import { checkRoom } from "../audio/room";
import { keepFiles } from "../audio/storage";
import { Team } from "../audio/team";
import type { TrackProgress } from "../load/load-song";
import type { Stage } from "../load/use-builder";
import {
  addSong,
  LOADING,
  library,
  nextTrack,
  outlinesOf,
  sweep,
  trackFile,
} from "../song/library";
import { POINTS, pack, type Recording } from "../song/recording";
import { SPLIT, splitUp, wholeOf } from "../song/split";

/** Entre lo que ocupan las cuatro sin comprimir y lo que ocupan guardadas: por lo bajo, y casi siempre. */
const SMALLEST = 0.2;
const USUAL = 0.45;
/** Lo que ocupan las notas de cada parte mientras se trabaja, por segundo de canción. */
const NOTES = 90_000;
/** De lo que se espera, cuánto es escuchar. Lo otro es guardar las pistas. */
const HEARING = 0.92;
/** Cada hilo necesita unos 150 MB: con poca memoria, el celu cerraría la app. */
const MANY = 4;
const FEW = 2;
const PLENTY = 8;

interface SeparateOptions {
  onProgress?(tracks: readonly TrackProgress[], stage: Stage): void;
  signal?: AbortSignal;
}

/** Con cuántos hilos conviene. Safari y Firefox no dicen cuánta memoria hay: se va a lo seguro. */
const hands = () => {
  const { deviceMemory = 0 } = navigator as { deviceMemory?: number };
  return deviceMemory >= PLENTY ? MANY : FEW;
};

/**
 * Separa una canción que vino entera en voz, batería, bajo y lo demás. Queda en el lugar de la que estaba, con todo lo
 * que ya le hayan puesto. Si algo sale mal, sigue como estaba.
 */
export const separate = (song: Recording, options: SeparateOptions = {}): Promise<Recording> =>
  navigator.locks.request(LOADING, options.signal ? { signal: options.signal } : {}, () =>
    work(song, options),
  );

async function work({ id }: Recording, { onProgress, signal }: SeparateOptions) {
  await sweep();
  void keepFiles();
  const current = async () => {
    const song = await library.find(id);
    const whole = song && wholeOf(song);
    if (!whole) throw new Explained("Esta canción ya no está, o ya la separaste.");
    return { song, whole, outlines: await outlinesOf(id) };
  };
  const { song, whole, outlines } = await current();
  const seconds = (outlines[song.tracks.indexOf(whole)]?.length ?? 0) / POINTS;
  const bytes = seconds * song.sampleRate * 4 * SPLIT.length;
  const notes = seconds * NOTES * SPLIT.length;
  await checkRoom(bytes * SMALLEST + notes, bytes * USUAL + notes);

  const progress = SPLIT.map(({ name }): TrackProgress => ({ name, part: 0 }));
  let shared = 0;
  const report = () => {
    const heard = progress.reduce((sum, { part }) => sum + part, 0) / progress.length;
    onProgress?.([...progress], {
      doing: heard < 1 ? "Escuchando qué toca cada uno" : "Guardando cada pista",
      part: HEARING * heard + (1 - HEARING) * shared,
    });
  };
  report();
  const files = SPLIT.map(({ part }) => `${TEMPORARY}${part}`);
  const next = nextTrack(song.tracks);
  const to = SPLIT.map((_, index) => trackFile(id, next + index));
  const team = new Team(signal, hands());
  try {
    await team.each([...SPLIT.keys()], async (media, index) => {
      const { part, name } = SPLIT[index] as (typeof SPLIT)[number];
      const change = (part: number) => {
        progress[index] = { name, part };
        report();
      };
      await media.ask(
        { type: "hear", file: whole.file, part, notes: files[index] as string },
        [],
        change,
      );
      change(1);
    });
    const { peaks, outlines: drawn } = await team.run((media) =>
      media.ask<Split & { outlines: Float32Array[] }>(
        { type: "share", file: whole.file, notes: files, to },
        [],
        (part) => {
          shared = part;
          report();
        },
      ),
    );
    signal?.throwIfAborted();
    // Mientras tanto la pudieron cambiar desde otra ventana.
    const latest = await current();
    const portions = to.map((file, index) => ({
      file,
      outline: pack(drawn[index] ?? new Float32Array()),
      peak: peaks[index] ?? 0,
    }));
    const done = splitUp(latest.song, latest.outlines, latest.whole, portions);
    await addSong(done.recording, done.outlines);
    return done.recording;
  } finally {
    team.stop();
    // La que las traía juntas, o lo que quedó por la mitad.
    await sweep();
  }
}
