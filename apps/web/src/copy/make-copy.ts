/** Junta una canción, o un repertorio con todas las suyas, en un archivo para llevar a otro equipo. */
import { crc32 } from "../audio/crc";
import { Explained } from "../audio/explain";
import type { Summed } from "../audio/incoming";
import { isComplete, sizeOf, storedFile } from "../audio/storage";
import { Team } from "../audio/team";
import { library, outlinesOf } from "../song/library";
import type { Recording } from "../song/recording";
import { headline, type Setlist } from "../song/setlist";
import { recall } from "../ui/memory";
import { type OwnWord, ownWords } from "../voice/own";
import {
  type Attached,
  type CopiedSong,
  type CopiedWord,
  INDEX,
  OWN,
  type Own,
  readCopy,
  toBase64,
  written,
} from "./format";
import { LARGEST, type Packed, packedSize, zip } from "./zip";

/** Lo que tiene cada una en este equipo, aparte de lo grabado. */
export const ownOf = (id: string): Own =>
  Object.fromEntries(
    OWN.flatMap((name) => {
      const saved = recall(`${name} ${id}`);
      return saved === null ? [] : [[name, saved]];
    }),
  );

/** Los órdenes que son solo de un repertorio que no va, en otro equipo no significan nada. */
export const carried = (recording: Recording, setlists: readonly Setlist[]): Recording => ({
  ...recording,
  others: recording.others?.filter(
    ({ setlist }) => setlist === undefined || setlists.some(({ id }) => id === setlist),
  ),
});

/** Los nombres de archivo que ningún sistema rechaza. */
export const plainName = (name: string, otherwise: string) =>
  name
    .replace(/[\\/:*?"<>|\p{Cc}]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^\.+|\.+$/g, "")
    .slice(0, 80)
    .trim() || otherwise;

/** Dos canciones con el mismo nombre no pueden ir en la misma carpeta. */
function folders(songs: readonly Recording[]): string[] {
  const used = new Set<string>();
  return songs.map(({ title }) => {
    const base = plainName(title, "Canción");
    let name = base;
    for (let count = 2; used.has(name.toLowerCase()); count++) name = `${base} ${count}`;
    used.add(name.toLowerCase());
    return name;
  });
}

interface CopyOptions {
  /** Cuánto va, de 0 a 1. */
  onProgress?(part: number): void;
  signal?: AbortSignal;
}

export const copySong = (id: string, options?: CopyOptions) =>
  copy({ songs: [id], setlists: [], title: (songs) => songs[0]?.title ?? "" }, options);

export const copySetlist = (setlist: Setlist, now: Date, options?: CopyOptions) => {
  const songs = setlist.entries.flatMap((entry) => ("song" in entry ? entry.song : []));
  const { title, detail } = headline(setlist, new Date(0));
  const name = [title, detail].filter(Boolean).join(", ");
  return copy({ songs: [...new Set(songs)], setlists: [setlist], title: () => name }, options, now);
};

/** Uno de los archivos de la copia de todo. Los repertorios van en cada uno, que casi no pesan. */
export const copyPiece = (
  title: string,
  { songs, setlists, voice }: Pick<Contents, "songs" | "setlists" | "voice">,
  now: Date,
  options?: CopyOptions,
) => copy({ songs, setlists, voice, title: () => title }, options, now);

interface Contents {
  songs: readonly string[];
  setlists: readonly Setlist[];
  voice?: readonly CopiedWord[] | undefined;
  title: (songs: readonly Recording[]) => string;
}

export const packedVoice = async () => (await ownWords.all()).map(packed);

/** La voz guía que grabaron. Pesa muy poco: va entera en la lista. */
export async function copyVoice(now = new Date()): Promise<File> {
  const voice = await packedVoice();
  const index = written({ songs: [], setlists: [], voice, made: now.getTime() });
  readCopy(index);
  return archive("Voz guía", [indexed(index)], now);
}

export const packed = ({ id, samples }: OwnWord): CopiedWord => ({
  id,
  samples: toBase64(new Uint8Array(samples.buffer, samples.byteOffset, samples.byteLength)),
});

function indexed(index: string): Packed {
  const bytes = new TextEncoder().encode(index);
  return { path: INDEX, content: new Blob([bytes]), crc: crc32(bytes) };
}

const archive = (name: string, files: readonly Packed[], now: Date) =>
  new File([zip(files, now)], `${plainName(name, "Copia")} (WorshipFlow).zip`, {
    type: "application/zip",
  });

async function copy(
  { songs: ids, setlists, voice, title }: Contents,
  { onProgress, signal }: CopyOptions = {},
  now = new Date(),
): Promise<File> {
  // El himno está en todos los equipos, y las que se borraron no están en ninguno.
  const found = await Promise.all(ids.map((id) => library.find(id)));
  const songs = found.filter((song) => song !== null);
  const homes = folders(songs);
  const tracks = songs.flatMap((song, index) =>
    song.tracks.map(({ file, name }, at) => {
      const number = String(at + 1).padStart(2, "0");
      const path = `${homes[index]}/${number} ${plainName(name, "Pista")}.flac`;
      return { song, file, path };
    }),
  );
  const sizes = await Promise.all(tracks.map(({ file }) => sizeOf(file)));
  for (const { song, file } of tracks) {
    if (await isComplete(file)) continue;
    throw new Explained(
      `En este equipo falta una pista de «${song.title}». Cargala de nuevo y probá otra vez.`,
    );
  }
  const listed = tracks.map(({ path }, index) => ({ path, size: sizes[index] as number }));
  if (packedSize(listed) > LARGEST - 100_000_000) {
    throw new Explained(
      "Es demasiado para un solo archivo. Llevá las canciones de a una, desde «Ajustar».",
    );
  }

  const all = Math.max(
    1,
    sizes.reduce((sum, size) => sum + size, 0),
  );
  const parts = tracks.map(() => 0);
  const attached: Attached[] = [];
  const team = new Team(signal);
  try {
    const order = tracks.map((_, index) => index);
    await team.each(order, async (media, index) => {
      const { file, path } = tracks[index] as (typeof tracks)[number];
      const summed = await media.ask<Summed>({ type: "sum", file }, [], (part) => {
        parts[index] = part * (sizes[index] as number);
        onProgress?.(parts.reduce((sum, one) => sum + one, 0) / all);
      });
      attached[index] = { path, ...summed };
    });
  } finally {
    team.stop();
  }

  const copied: CopiedSong[] = [];
  for (const song of songs) {
    const outlines = await outlinesOf(song.id);
    copied.push({
      recording: carried(song, setlists),
      files: attached.filter((_, index) => tracks[index]?.song === song),
      outlines: song.tracks.map((_, index) => toBase64(outlines[index] ?? new Uint8Array())),
      own: ownOf(song.id),
    });
  }
  const index = written({
    ...{ songs: copied, setlists, made: now.getTime() },
    ...(voice && voice.length > 0 && { voice }),
  });
  // Si del otro lado no se fuera a poder leer, hay que saberlo ahora y no cuando haga falta.
  readCopy(index);
  const files = [indexed(index)];
  for (const [index, { path, crc }] of attached.entries()) {
    const { file } = tracks[index] as (typeof tracks)[number];
    files.push({ path, content: await storedFile(file), crc });
  }
  signal?.throwIfAborted();
  return archive(title(songs), files, now);
}
