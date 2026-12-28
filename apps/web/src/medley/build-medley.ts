import { Explained } from "../audio/explain";
import { checkRoom } from "../audio/room";
import { keepFiles } from "../audio/storage";
import { Team } from "../audio/team";
import { evenNew } from "../live/evenness";
import { inheritMix } from "../live/mix";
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
import {
  evened,
  type Ingredient,
  joinable,
  loudness,
  type Medley,
  planned,
  trimmed,
} from "../song/medley";
import type { Recording } from "../song/recording";
import { pack } from "../song/recording";
import { areReady, makeVersions } from "../song/versions";
import { compose, type Joined } from "./compose";

/** Entre lo que ocupa sin comprimir y lo que ocupa guardada: por lo bajo, y casi siempre. */
const SMALLEST = 0.15;
const USUAL = 0.4;
/** De lo que se espera, cuánto es preparar los otros tonos y tempos, si hace falta: es lo que más cuentas lleva. */
const PREPARING = 0.75;

/** Qué se une, y cómo se va a llamar. */
export interface Written {
  title: string;
  medley: Medley;
}

interface BuildOptions {
  onProgress?(tracks: readonly TrackProgress[], stage: Stage): void;
  signal?: AbortSignal;
  /** Cómo estaba, si ya lo habían armado. */
  before?: Recording | undefined;
}

/**
 * Une las partes en una canción nueva, que queda guardada como cualquier otra. Las canciones de donde salen no se
 * tocan. Si algo sale mal, el medley de antes sigue como estaba.
 */
export const buildMedley = (written: Written, options: BuildOptions = {}): Promise<Recording> =>
  navigator.locks.request(LOADING, options.signal ? { signal: options.signal } : {}, () =>
    build(written, options),
  );

async function gathered({ songs }: Medley): Promise<Ingredient[]> {
  const found = await Promise.all(
    songs.map(async ({ id, title, manner }) => {
      const recording = await library.find(id);
      if (!recording) throw new Explained(`«${title}» ya no está en este equipo.`);
      return { recording, manner, level: loudness(recording, await outlinesOf(id)) };
    }),
  );
  const first = found[0]?.level ?? 0;
  return found.map(({ level, ...song }) => ({ ...song, gain: evened(level, first) }));
}

async function build({ title, medley: chosen }: Written, options: BuildOptions) {
  const { onProgress, signal, before } = options;
  await sweep();
  void keepFiles();
  const medley = trimmed(chosen);
  const songs = await gathered(medley);

  // Primero, las que van en otro tono o a otro tempo. Lo que quede de más lo borra el taller.
  const waiting: Ingredient[] = [];
  for (const song of songs) {
    if (!(await areReady(joinable(song.recording), song.manner))) waiting.push(song);
  }
  const begun = waiting.length > 0 ? PREPARING : 0;
  const rows = waiting.map(({ recording }): TrackProgress => ({ name: recording.title, part: 0 }));
  for (const [index, { recording, manner }] of waiting.entries()) {
    await makeVersions(joinable(recording), manner, {
      signal,
      onProgress(part) {
        rows[index] = { name: recording.title, part };
        onProgress?.([...rows], {
          doing: "Llevando cada canción a su tono y su tempo",
          part: (begun * (index + part)) / waiting.length,
        });
      },
    });
    signal?.throwIfAborted();
  }

  const plan = planned(songs, medley.pieces);
  const id = before?.id ?? crypto.randomUUID().slice(0, 8);
  // Los archivos de antes no se pisan: hasta que estén todos los nuevos, el medley es el que era.
  const next = nextTrack(before?.tracks ?? []);
  const progress = plan.slots.map(({ name }): TrackProgress => ({ name, part: 0 }));
  const change = (index: number, news: Partial<TrackProgress>) => {
    progress[index] = { ...(progress[index] as TrackProgress), ...news };
    const done = progress.reduce((sum, { part }) => sum + part, 0) / progress.length;
    onProgress?.([...progress], {
      doing: "Uniendo las partes, pista por pista",
      part: begun + (1 - begun) * done,
    });
  };
  const bytes = plan.frames * 4 * plan.slots.length;
  await checkRoom(bytes * SMALLEST, bytes * USUAL);
  const joined: Joined[] = plan.slots.map((_, index) => ({
    file: trackFile(id, next + index),
    outline: new Uint8Array(),
    damaged: false,
  }));
  const team = new Team(signal);
  try {
    await team.each([...plan.slots.keys()], async (media, index) => {
      const { files, pieces } = plan.slots[index] as (typeof plan.slots)[number];
      const own = joined[index] as Joined;
      const { damaged, outline } = await media.ask<{ damaged: boolean; outline: Float32Array }>(
        { type: "join", files, file: own.file, rate: plan.sampleRate, frames: plan.frames, pieces },
        [],
        (part) => change(index, { part }),
      );
      joined[index] = { ...own, damaged, outline: pack(outline) };
      change(index, { part: 1, outline: pack(outline) });
    });
    signal?.throwIfAborted();
    const credits = songs.map(({ recording }) => recording.credits);
    const { recording, outlines } = compose({ id, title, credits, medley, plan, joined, before });
    await addSong(recording, outlines);
    if (!before) inheritMix(id, plan.slots);
    evenNew(recording, outlines);
    return recording;
  } finally {
    team.stop();
    // Las de antes, o las que quedaron por la mitad.
    await sweep();
  }
}
