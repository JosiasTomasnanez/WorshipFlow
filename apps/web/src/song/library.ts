/** Las canciones cargadas en este equipo. */
import { TEMPORARY } from "../audio/incoming";
import { removeOthers } from "../audio/storage";
import type { Outlines, Recording, Track } from "./recording";
import { read, Shelf } from "./store";
import { VERSIONS } from "./versions";

const FILES = "cancion-";
export const trackFile = (id: string, track: number) => `${FILES}${id}-${track}.flac`;

/** Desde qué número van las pistas nuevas de una canción que ya estaba: las de antes no se pisan. */
export const nextTrack = (tracks: readonly Pick<Track, "file">[]) =>
  1 + Math.max(-1, ...tracks.map(({ file }) => Number(/-(\d+)\.flac$/.exec(file)?.[1] ?? -1)));

const byTitle = new Intl.Collator("es", { numeric: true, sensitivity: "base" });

/** Por orden alfabético. */
export const library = new Shelf<Recording>("canciones", (songs) =>
  [...songs].sort(
    (one, other) => byTitle.compare(one.title, other.title) || one.added - other.added,
  ),
);

export const outlinesOf = async (id: string): Promise<Outlines> =>
  (await read<Outlines | undefined>("dibujos", (outlines) => outlines.get(id))) ?? [];

export const addSong = (recording: Recording, outlines: Outlines) =>
  library.put(recording, { dibujos: (all) => all.put(outlines, recording.id) });

export const saveSong = (recording: Recording) => library.put(recording);

/** Primero de la lista y después los archivos: si se corta en el medio, quedan sueltos y se limpian. */
export async function removeSong(id: string) {
  await library.remove(id, { dibujos: (all) => all.delete(id) });
  await removeOthers(`${VERSIONS}${FILES}${id}-`, () => false);
  await removeOthers(`${FILES}${id}-`, () => false);
}

/** Una sola carga a la vez, aunque la app esté abierta en dos ventanas: la otra espera. */
export const LOADING = "cargar";

/** Si no se está cargando nada, borra lo que haya quedado de una carga que se cortó. */
export const tidy = () =>
  navigator.locks.request(LOADING, { ifAvailable: true }, (free) => free && sweep());

/** Borra las pistas que no son de ninguna canción. Solo se la llama teniendo el turno de `LOADING`. */
export async function sweep() {
  await removeOthers(TEMPORARY, () => false);
  // Si la lista no se puede leer, no se borra nada.
  const songs = await library.all();
  const known = new Set(songs.flatMap(({ tracks }) => tracks.map(({ file }) => file)));
  await removeOthers(FILES, (file) => known.has(file));
}
