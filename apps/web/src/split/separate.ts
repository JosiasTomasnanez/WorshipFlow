import type { Split } from "../audio/media-host";
import { checkRoom } from "../audio/room";
import { keepFiles, removeOthers, sizeOf } from "../audio/storage";
import { Team } from "../audio/team";
import type { TrackProgress } from "../load/load-song";
import type { Stage } from "../load/use-builder";
import { editorOf } from "../song/editing";
import {
  addSong,
  LOADING,
  library,
  nextTrack,
  outlinesOf,
  sweep,
  trackFile,
} from "../song/library";
import { POINTS, pack } from "../song/recording";
import { SPLIT, type SplitPart, splitUp, wholeOf } from "../song/split";

/** Entre lo que ocupan las cuatro sin comprimir y lo que ocupan guardadas: por lo bajo, y casi siempre. */
const SMALLEST = 0.2;
const USUAL = 0.45;
/** Lo que ocupan las notas de cada parte mientras se trabaja, por segundo de canción: 2 KB cada 1024 muestras. */
const NOTES = (44_100 / 1024) * 2048;
/** Lo anotado puede estar completo, pero hasta que no se lo revisa no se sabe. */
const NEARLY = 0.99;
/** De lo que se espera, cuánto es escuchar. Lo otro es guardar las pistas. */
const HEARING = 0.92;
/** Cada hilo necesita unos 150 MB: con poca memoria, el celu cerraría la app. */
const MANY = 4;
const FEW = 2;
const PLENTY = 8;

/** Lo que se anotó de una canción. Lleva el nombre de su archivo: si la cambian por otra, no sirve. */
const NOTED = "notas-";
const notesOf = (file: string, part: SplitPart) => `${NOTED}${file}-${part}`;

/** Se separa de a una, aunque la app esté abierta en dos ventanas. */
const SPLITTING = "separar";

/** Borra lo anotado de las que ya no se van a separar. */
export async function dropNotes() {
  try {
    await navigator.locks.request(SPLITTING, { ifAvailable: true }, async (free) => {
      if (free) await removeOthers(NOTED, () => false);
    });
  } catch {
    // Es para liberar lugar. Si no se puede ahora, será la próxima vez.
  }
}

interface SeparateOptions {
  onProgress?(tracks: readonly TrackProgress[], stage: Stage): void;
  signal?: AbortSignal;
}

/** Con cuántos hilos conviene. Safari y Firefox no dicen cuánta memoria hay: se va a lo seguro. */
const hands = () => {
  const { deviceMemory = 0 } = navigator as { deviceMemory?: number };
  return deviceMemory >= PLENTY ? MANY : FEW;
};

/** Como está ahora. Nada, si la borraron o si ya está separada. */
async function current(id: string) {
  const outlines = await outlinesOf(id);
  const kept = await library.find(id);
  // Si la están corrigiendo, lo último puede no haber llegado al disco.
  const song = kept && (editorOf(id)?.now() ?? kept);
  const whole = song && wholeOf(song);
  return whole ? { song, whole, outlines } : null;
}

/**
 * Separa una canción que vino entera en voz, batería, bajo y lo demás. Queda en el lugar de la que estaba, con todo lo
 * que ya le hayan puesto. Si algo sale mal, sigue como estaba. Si se corta, la próxima vez sigue desde donde quedó.
 * Contesta si la separó: mientras esperaba su turno la pudieron borrar.
 */
export async function separate(id: string, options: SeparateOptions = {}): Promise<boolean> {
  void keepFiles();
  const { signal } = options;
  return navigator.locks.request(SPLITTING, signal ? { signal } : {}, () => work(id, options));
}

async function work(id: string, { onProgress, signal }: SeparateOptions): Promise<boolean> {
  const before = await current(id);
  if (!before) return false;
  const { song, whole, outlines } = before;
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
  const files = SPLIT.map(({ part }) => notesOf(whole.file, part));
  await removeOthers(NOTED, (name) => files.includes(name));
  // Si se había cortado, se cuenta desde donde quedó. Nunca vuelve atrás: parecería que se perdió algo.
  const advance = (index: number, part: number) => {
    const { name, part: before } = progress[index] as TrackProgress;
    progress[index] = { name, part: Math.max(before, part) };
  };
  const noted = await Promise.all(files.map(sizeOf));
  for (const [index, size] of noted.entries()) {
    advance(index, Math.min(size / (seconds * NOTES), NEARLY));
  }
  report();
  const team = new Team(signal, hands());
  try {
    await team.each([...SPLIT.keys()], async (media, index) => {
      const { part } = SPLIT[index] as (typeof SPLIT)[number];
      const notes = files[index] as string;
      await media.ask({ type: "hear", file: whole.file, part, notes }, [], (part) => {
        advance(index, part);
        report();
      });
      advance(index, 1);
      report();
    });
    const options = signal ? { signal } : {};
    // Escuchar no molesta a nadie. Recién acá hace falta el turno: aparecen pistas nuevas.
    return await navigator.locks.request(LOADING, options, async () => {
      try {
        const next = nextTrack((await current(id))?.song.tracks ?? []);
        const to = SPLIT.map((_, index) => trackFile(id, next + index));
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
        const portions = to.map((file, index) => ({
          file,
          outline: pack(drawn[index] ?? new Float32Array()),
          peak: peaks[index] ?? 0,
        }));
        // Mientras tanto le pudieron cambiar algo, o la pueden estar cambiando: desde acá, todo de una vez.
        const latest = await current(id);
        signal?.throwIfAborted();
        if (latest?.whole.file !== whole.file) return false;
        const done = splitUp(latest.song, latest.outlines, latest.whole, portions);
        const editor = editorOf(id);
        editor?.adopt(done.recording, done.outlines);
        try {
          await addSong(done.recording, done.outlines);
        } catch (error) {
          editor?.adopt(latest.song, latest.outlines);
          throw error;
        }
        return true;
      } finally {
        // La que las traía juntas, o lo que quedó por la mitad.
        await sweep();
      }
    });
  } finally {
    team.stop();
  }
}
