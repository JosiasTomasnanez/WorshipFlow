import type { Split } from "../audio/media-host";
import { checkRoom } from "../audio/room";
import { keepFiles, removeOthers, sizeOf } from "../audio/storage";
import { Team } from "../audio/team";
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
import { SPLIT, splitUp, wholeOf } from "../song/split";
import { pace } from "./pace";

/** Entre lo que ocupan las cuatro sin comprimir y lo que ocupan guardadas: por lo bajo, y casi siempre. */
const SMALLEST = 0.2;
const USUAL = 0.45;
/** Lo que ocupan las notas mientras se trabaja, por segundo de canción: tres pistas sin comprimir, y un tercio dos veces. */
const NOTES = 44_100 * 12 * 1.34;
/** De lo que se espera, cuánto es escuchar. Lo otro es guardar las pistas. */
const HEARING = 0.97;
/** Cada hilo necesita unos 200 MB: con poca memoria, el celu cerraría la app. */
const MANY = 4;
const FEW = 2;
/** Cuántos GB hacen falta para usar muchos, y con cuántos menos conviene uno solo. */
const PLENTY = 8;
const SCARCE = 4;

/** Lo que se anotó de una canción en cada mirada. Lleva el nombre de su archivo: si la cambian por otra, no sirve. */
const NOTED = "notas-";
const notesOf = (file: string, which: number) => `${NOTED}${file}-${which}`;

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

/** Cómo va, y cuántos segundos faltan, si ya se sabe. */
export type Progress = Stage & { left: number | null };

interface SeparateOptions {
  onProgress?(progress: Progress): void;
  /** Terminó una mirada: desde acá, aunque se corte, esa no se hace de nuevo. */
  onNoted?(): void;
  /** Con un hilo solo, que es lo que menos memoria pide. */
  careful?: boolean;
  signal?: AbortSignal;
}

/** Con cuántos hilos conviene. Safari y Firefox no dicen cuánta memoria hay: se va a lo seguro. */
const hands = () => {
  const { deviceMemory = SCARCE } = navigator as { deviceMemory?: number };
  return deviceMemory >= PLENTY ? MANY : deviceMemory < SCARCE ? 1 : FEW;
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

async function work(id: string, options: SeparateOptions): Promise<boolean> {
  const { onProgress, onNoted, careful, signal } = options;
  const before = await current(id);
  if (!before) return false;
  const { song, whole, outlines } = before;
  const seconds = (outlines[song.tracks.indexOf(whole)]?.length ?? 0) / POINTS;
  const bytes = seconds * song.sampleRate * 4 * SPLIT.length;
  const notes = seconds * NOTES;
  await checkRoom(bytes * SMALLEST + notes, bytes * USUAL + notes);

  let shared = 0;
  let heard = 0;
  /** Cuánto va de cada mirada. */
  let looks: number[] = [];
  let left = pace(0, performance.now());
  const report = () => {
    // Si una se corta hay que hacerla de nuevo, pero no se cuenta para atrás: parecería que se perdió algo.
    heard = Math.max(heard, looks.reduce((sum, part) => sum + part, 0) / Math.max(1, looks.length));
    const part = HEARING * heard + (1 - HEARING) * shared;
    const doing = heard < 1 ? "Escuchando qué toca cada uno" : "Guardando cada pista";
    onProgress?.({ doing, part, left: left(part, performance.now()) });
    return part;
  };
  report();
  const team = new Team(signal, careful ? 1 : hands());
  try {
    const sizes = await team.run((media) =>
      media.ask<readonly number[]>({ type: "looks", file: whole.file }),
    );
    const files = sizes.map((_, which) => notesOf(whole.file, which));
    await removeOthers(NOTED, (name) => files.includes(name));
    // Si se había cortado, las que están enteras no se hacen otra vez.
    const noted = await Promise.all(files.map(sizeOf));
    looks = sizes.map((size, which) => (noted[which] === size ? 1 : 0));
    left = pace(report(), performance.now());
    const missing = [...sizes.keys()].filter((which) => looks[which] === 0);
    await team.each(missing, async (media, which) => {
      const notes = files[which] as string;
      await media.ask({ type: "hear", file: whole.file, which, notes }, [], (part) => {
        looks[which] = part;
        report();
      });
      looks[which] = 1;
      report();
      onNoted?.();
    });
    // Escuchar no molesta a nadie. Recién acá hace falta el turno: aparecen pistas nuevas.
    return await navigator.locks.request(LOADING, signal ? { signal } : {}, async () => {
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
