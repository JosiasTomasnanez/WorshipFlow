/** Deja en este equipo una canción o un repertorio que vino de otro, tal como estaban allá. */
import type { Incoming, Summed } from "../audio/incoming";
import { checkRoom } from "../audio/room";
import { isComplete, keepFiles, sizeOf } from "../audio/storage";
import { Team } from "../audio/team";
import { forgetUnfinished } from "../song/arrangements";
import { addSong, LOADING, library, nextTrack, sweep, trackFile } from "../song/library";
import type { Recording } from "../song/recording";
import { headline, type Setlist } from "../song/setlist";
import { setlists } from "../song/setlists";
import { remember } from "../ui/memory";
import { ownWords } from "../voice/own";
import { type CopiedSong, type CopiedWord, type Copy, CopyError, fromBase64, OWN } from "./format";
import { carried, ownOf, packed } from "./make-copy";

/** Una copia ya leída, con dónde está cada pista. */
export interface Arrived extends Copy {
  sources: ReadonlyMap<string, Incoming>;
}

const same = (one: unknown, other: unknown) => JSON.stringify(one) === JSON.stringify(other);

/** Lo que hace que una canción sea esa: cómo se llaman los archivos en cada equipo no importa. */
const essence = (recording: Recording, setlists: readonly Setlist[]) => ({
  ...carried(recording, setlists),
  tracks: recording.tracks.map(({ file, ...track }) => track),
});

/** `broken`: es la misma, pero acá le falta alguna pista. */
type Standing = "new" | "same" | "broken" | "different";

export async function standing({ recording, files, own }: CopiedSong, { setlists }: Copy) {
  const here = await library.find(recording.id);
  if (!here) return "new" satisfies Standing;
  const alike =
    same(essence(here, setlists), essence(recording, setlists)) && same(ownOf(here.id), own);
  if (!alike) return "different" satisfies Standing;
  for (const [index, { file }] of here.tracks.entries()) {
    const whole = (await sizeOf(file)) === files[index]?.size && (await isComplete(file));
    if (!whole) return "broken" satisfies Standing;
  }
  return "same" satisfies Standing;
}

/** Cómo se la nombra cuando hay que elegir. */
export const VOICE = "La voz guía";
/** Hay una sola: no tiene nombre interno. */
const VOICE_ID = "voz";

/** Lo que ya trajo otra copia de las que eligieron juntas, y de cuándo era esa copia. */
export class Brought {
  private readonly made = new Map<string, number>();

  note(id: string, { made }: Copy) {
    if (made !== undefined) this.made.set(id, made);
  }

  noteVoice(copy: Copy) {
    this.note(VOICE_ID, copy);
  }

  /** Lo trajo una de antes que esta: no hay nada que preguntar, se la cambia por la nueva. */
  older(id: string, { made }: Copy): boolean {
    return made !== undefined && this.at(id) < made;
  }

  olderVoice(copy: Copy): boolean {
    return this.older(VOICE_ID, copy);
  }

  /** Se saca lo que ya vino, si era igual de nuevo o más. */
  rest<T extends Copy>(copy: T): T {
    const { made, songs, setlists, voice, ...others } = copy;
    if (made === undefined) return copy;
    const wanted = (id: string) => !this.made.has(id) || this.at(id) < made;
    return {
      ...(others as T),
      made,
      songs: songs.filter(({ recording }) => wanted(recording.id)),
      setlists: setlists.filter(({ id }) => wanted(id)),
      ...(voice && wanted(VOICE_ID) && { voice }),
    };
  }

  private at(id: string): number {
    return this.made.get(id) ?? Number.POSITIVE_INFINITY;
  }
}

/** Lo que ya está en este equipo, y es distinto: hay que preguntar con cuál se quedan. */
export async function clashing(
  copies: readonly Copy[],
  brought: Brought,
  now: Date,
): Promise<string[]> {
  const names: string[] = [];
  for (const copy of copies) {
    for (const song of copy.songs) {
      if (brought.older(song.recording.id, copy)) continue;
      if ((await standing(song, copy)) === "different") names.push(song.recording.title);
    }
    for (const setlist of copy.setlists) {
      if (brought.older(setlist.id, copy)) continue;
      const here = await setlists.find(setlist.id);
      if (here && !same(here, setlist)) names.push(headline(setlist, now).title);
    }
    if (copy.voice && !brought.older(VOICE_ID, copy)) {
      const here = await ownWords.all();
      if (here.length > 0 && !same(here.map(packed), copy.voice)) names.push(VOICE);
    }
  }
  return [...new Set(names)];
}

interface RestoreOptions {
  /** Cuánto va de cada pista, de 0 a 1. */
  onProgress?(parts: readonly number[]): void;
  signal?: AbortSignal;
}

/** Hasta que no está entera, la que hubiera sigue como estaba. */
export const restoreSong = (song: CopiedSong, from: Arrived, options: RestoreOptions = {}) =>
  navigator.locks.request(LOADING, options.signal ? { signal: options.signal } : {}, () =>
    restore(song, from, options),
  );

async function restore(
  { recording, files, outlines, own }: CopiedSong,
  { sources, setlists }: Arrived,
  { onProgress, signal }: RestoreOptions,
): Promise<Recording> {
  await sweep();
  void keepFiles();
  const { id } = recording;
  const here = await library.find(id);
  const drawings = outlines.map(fromBase64);
  const next = nextTrack(here?.tracks ?? []);
  const tracks = recording.tracks.map((track, index) => ({
    ...track,
    file: trackFile(id, next + index),
  }));
  const size = files.reduce((sum, { size }) => sum + size, 0);
  await checkRoom(size, size);

  const parts = files.map(() => 0);
  onProgress?.([...parts]);
  const team = new Team(signal);
  try {
    await team.each([...files.keys()], async (media, index) => {
      const { path, size, crc } = files[index] as (typeof files)[number];
      const source = sources.get(path);
      if (!source) throw new CopyError("damaged");
      const file = (tracks[index] as (typeof tracks)[number]).file;
      const summed = await media.ask<Summed>({ type: "bring", source, file }, [], (part) => {
        parts[index] = part;
        onProgress?.([...parts]);
      });
      if (summed.size !== size || summed.crc !== crc) throw new CopyError("damaged");
    });
    signal?.throwIfAborted();
    // Lo que en este equipo era solo de un repertorio que no vino, sigue valiendo si las partes son las mismas.
    const local = same(here?.parts, recording.parts)
      ? (here?.others ?? []).filter(
          (one) => one.setlist && !setlists.some(({ id }) => id === one.setlist),
        )
      : [];
    const others = [...(recording.others ?? []), ...local];
    const whole: Recording = { ...recording, tracks, ...(others.length > 0 && { others }) };
    await addSong(whole, drawings);
    for (const name of OWN) remember(`${name} ${id}`, own[name] ?? null);
    forgetUnfinished(id);
    return whole;
  } finally {
    team.stop();
    // Las que quedaron por la mitad, o las de antes si se la cambió.
    await sweep();
  }
}

export const restoreSetlist = (setlist: Setlist) => setlists.put(setlist);

/** Es de una persona: la que hubiera se va entera, para que no se mezclen dos voces. */
export const restoreVoice = (words: readonly CopiedWord[]) =>
  ownWords.replace(
    words.map(({ id, samples }) => ({
      id,
      samples: new Int16Array(fromBase64(samples).slice().buffer),
    })),
  );
