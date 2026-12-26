/**
 * Las pistas guardadas en el equipo.
 *
 * Van en la carpeta privada que el navegador le da a la app: se leen por partes, sin internet y
 * sin que aparezcan entre las fotos o los archivos del celular.
 */

import type { OpenFile } from "./media-host";

export type StorageProblem = "missing" | "busy" | "full" | "blocked";

export class StorageError extends Error {
  readonly problem: StorageProblem;
  readonly stem: number | null;

  constructor(problem: StorageProblem, stem: number | null = null, detail = "") {
    super(`almacenamiento: ${problem} ${detail}`);
    this.problem = problem;
    this.stem = stem;
  }

  /** El mismo problema, diciendo en qué pista fue. */
  at(stem: number) {
    return new StorageError(this.problem, stem, this.message);
  }
}

const FOLDER = "pistas";

/** Cuánto se espera a que otro suelte un archivo, en milisegundos. */
const PATIENCE = 2000;
/** Si lo tenía un hilo al que se frenó se espera más: Chrome le da dos segundos para que termine. */
const RELEASE = 4000;

const PROBLEMS: Record<string, StorageProblem> = {
  NotFoundError: "missing",
  NoModificationAllowedError: "busy",
  QuotaExceededError: "full",
};

const nameOf = (error: unknown) => (error instanceof DOMException ? error.name : "");

/** Otro lo está usando. Safari avisa con el segundo nombre. */
const isBusy = (error: unknown) =>
  ["NoModificationAllowedError", "InvalidStateError"].includes(nameOf(error));

const wait = (time: number) => new Promise((resolve) => setTimeout(resolve, time));

/** Lo que dijo el navegador, en los términos de la app. */
export const storageError = (error: unknown) =>
  error instanceof StorageError
    ? error
    : new StorageError(PROBLEMS[nameOf(error)] ?? "blocked", null, String(error));

async function folder(): Promise<FileSystemDirectoryHandle> {
  const root = await navigator.storage.getDirectory();
  return root.getDirectoryHandle(FOLDER, { create: true });
}

interface Lockable {
  createSyncAccessHandle(): Promise<OpenFile & { truncate(size: number): void }>;
}

/**
 * Un archivo lo puede tener abierto uno solo. Al salir de una canción y volver a entrar enseguida,
 * la vez anterior todavía lo está soltando: se espera un poco antes de darlo por ocupado.
 */
async function lock(handle: Lockable, patience: number) {
  const until = performance.now() + patience;
  for (;;) {
    try {
      return await handle.createSyncAccessHandle();
    } catch (error) {
      if (!isBusy(error)) throw error;
      if (performance.now() > until) throw new StorageError("busy", null, String(error));
      await wait(40);
    }
  }
}

/**
 * Solo desde un hilo aparte: en la pantalla el navegador no lo permite. Con `create` se empieza de cero,
 * sin nada de lo que haya quedado de un intento anterior. Con «more», se sigue con lo que haya.
 */
export async function openFile(name: string, create: boolean | "more"): Promise<OpenFile> {
  try {
    const handle = await (await folder()).getFileHandle(name, { create: create !== false });
    // Con lo que se sigue, el que lo tiene es uno al que recién se frenó.
    const patience = create === "more" ? RELEASE : PATIENCE;
    const file = await lock(handle as unknown as Lockable, patience);
    if (create === true) file.truncate(0);
    return file;
  } catch (error) {
    throw storageError(error);
  }
}

/** Le pide al navegador que no borre las pistas cuando falte lugar. Si no quiere, se sigue igual. */
export const keepFiles = () => navigator.storage.persist().catch(() => false);

/** Para leerlo sin adueñárselo: sirve aunque otro lo tenga abierto, como la canción que está sonando. */
export async function storedFile(name: string): Promise<File> {
  try {
    return await (await (await folder()).getFileHandle(name)).getFile();
  } catch (error) {
    throw storageError(error);
  }
}

/** Cuánto ocupa. Si no está, nada. */
export const sizeOf = (name: string): Promise<number> =>
  storedFile(name).then(
    ({ size }) => size,
    () => 0,
  );

/** La marca de FLAC se escribe recién al terminar: sin ella, el archivo quedó a medio hacer. */
export async function isComplete(name: string): Promise<boolean> {
  try {
    return (await (await storedFile(name)).slice(0, 4).text()) === "fLaC";
  } catch {
    return false;
  }
}

/** Borra lo que empieza con `prefix`, salvo `keep`. Es limpieza: si no se puede, se sigue igual. */
export async function removeOthers(prefix: string, keep: (name: string) => boolean) {
  const until = performance.now() + RELEASE;
  try {
    const names: string[] = [];
    for await (const name of (await folder()).keys()) names.push(name);
    for (const name of names) {
      if (name.startsWith(prefix) && !keep(name)) await removeFile(name, until);
    }
  } catch {
    // Quedará para la próxima vez.
  }
}

export async function removeFile(name: string, until = performance.now() + RELEASE): Promise<void> {
  for (;;) {
    try {
      return await (await folder()).removeEntry(name);
    } catch (error) {
      // Si no estaba, ya está.
      if (!isBusy(error) || performance.now() > until) return;
      await wait(100);
    }
  }
}
