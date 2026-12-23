/** Las canciones cargadas en este equipo. Las pistas van aparte, en archivos: están en `audio/storage.ts`. */
import { TEMPORARY } from "../audio/incoming";
import { removeOthers } from "../audio/storage";
import type { Outlines, Recording } from "./recording";

const NAME = "worshipflow";
const SONGS = "canciones";
/** El dibujo de cada pista. Ocupa bastante más que el resto, y solo hace falta para corregir algo. */
const OUTLINES = "dibujos";

const FILES = "cancion-";
export const trackFile = (id: string, track: number) => `${FILES}${id}-${track}.flac`;

let opened: Promise<IDBDatabase> | null = null;

function open(): Promise<IDBDatabase> {
  if (opened) return opened;
  const opening = new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(NAME, 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore(SONGS, { keyPath: "id" });
      request.result.createObjectStore(OUTLINES);
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  const forget = () => {
    if (opened === opening) opened = null;
  };
  opening.then((base) => {
    // Otra ventana con una versión más nueva necesita que esta la suelte.
    base.onversionchange = () => {
      base.close();
      forget();
    };
    base.onclose = forget;
  }, forget);
  opened = opening;
  return opening;
}

const answer = <T>(request: IDBRequest<T>) =>
  new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });

async function read<T>(store: string, ask: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return answer(ask((await open()).transaction(store).objectStore(store)));
}

/** La última lista completa, mientras nada haya cambiado: con ella el inicio aparece ya entero. */
let latest: readonly Recording[] | null = null;
export const knownSongs = () => latest;

/** Cuántas veces se escribió: con dos cambios a la vez, no se sabe cómo quedó la lista. */
let writes = 0;

/**
 * Hasta que no está en el disco no se da por guardado: pueden cerrar la app enseguida. `after` es cómo queda
 * la lista, para no volver a leerla.
 */
async function write(
  change: (songs: IDBObjectStore, outlines: IDBObjectStore) => void,
  after: (songs: readonly Recording[]) => readonly Recording[],
) {
  const before = latest;
  const turn = ++writes;
  latest = null;
  const base = await open();
  const work = base.transaction([SONGS, OUTLINES], "readwrite", { durability: "strict" });
  change(work.objectStore(SONGS), work.objectStore(OUTLINES));
  // Si la app se está cerrando, lo que no se pidió terminar se deshace.
  work.commit();
  await new Promise<void>((resolve, reject) => {
    work.oncomplete = () => resolve();
    work.onabort = () => reject(work.error);
  });
  latest = before && turn === writes ? sorted(after(before)) : null;
}

const byTitle = new Intl.Collator("es", { numeric: true, sensitivity: "base" });

const sorted = (songs: readonly Recording[]) =>
  [...songs].sort(
    (one, other) => byTitle.compare(one.title, other.title) || one.added - other.added,
  );

/** Todas, por orden alfabético. */
export async function allSongs(): Promise<readonly Recording[]> {
  const turn = writes;
  const found = sorted(await read<Recording[]>(SONGS, (songs) => songs.getAll()));
  // Si mientras tanto se guardó algo, esto ya es viejo.
  if (turn === writes) latest = found;
  return found;
}

export const findSong = async (id: string): Promise<Recording | null> =>
  (await read<Recording | undefined>(SONGS, (songs) => songs.get(id))) ?? null;

export const outlinesOf = async (id: string): Promise<Outlines> =>
  (await read<Outlines | undefined>(OUTLINES, (outlines) => outlines.get(id))) ?? [];

export const addSong = (recording: Recording, outlines: Outlines) =>
  write(
    (songs, all) => {
      songs.put(recording);
      all.put(outlines, recording.id);
    },
    (songs) => [...songs, recording],
  );

export const saveSong = (recording: Recording) =>
  write(
    (songs) => songs.put(recording),
    (songs) => songs.map((one) => (one.id === recording.id ? recording : one)),
  );

/** Primero de la lista y después los archivos: si se corta en el medio, quedan sueltos y se limpian. */
export async function removeSong(id: string) {
  await write(
    (songs, outlines) => {
      songs.delete(id);
      outlines.delete(id);
    },
    (songs) => songs.filter((one) => one.id !== id),
  );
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
  const known = new Set((await allSongs()).flatMap(({ tracks }) => tracks.map(({ file }) => file)));
  await removeOthers(FILES, (file) => known.has(file));
}
