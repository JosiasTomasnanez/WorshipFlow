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

const PROBLEMS: Record<string, StorageProblem> = {
  NotFoundError: "missing",
  NoModificationAllowedError: "busy",
  QuotaExceededError: "full",
};

const nameOf = (error: unknown) => (error instanceof DOMException ? error.name : "");

const explain = (error: unknown) =>
  new StorageError(PROBLEMS[nameOf(error)] ?? "blocked", null, String(error));

async function folder(): Promise<FileSystemDirectoryHandle> {
  const root = await navigator.storage.getDirectory();
  return root.getDirectoryHandle(FOLDER, { create: true });
}

interface Lockable {
  createSyncAccessHandle(): Promise<OpenFile>;
}

/**
 * Un archivo lo puede tener abierto uno solo. Al salir de una canción y volver a entrar enseguida,
 * la vez anterior todavía lo está soltando: se espera un poco antes de darlo por ocupado.
 */
async function lock(handle: Lockable): Promise<OpenFile> {
  const until = performance.now() + PATIENCE;
  for (;;) {
    try {
      return await handle.createSyncAccessHandle();
    } catch (error) {
      // Safari avisa con el segundo nombre.
      const busy = ["NoModificationAllowedError", "InvalidStateError"].includes(nameOf(error));
      if (!busy) throw error;
      if (performance.now() > until) throw new StorageError("busy", null, String(error));
      await new Promise((resolve) => setTimeout(resolve, 40));
    }
  }
}

/** Solo desde un hilo aparte: en la pantalla el navegador no lo permite. */
export async function openFile(name: string, create: boolean): Promise<OpenFile> {
  try {
    const handle = await (await folder()).getFileHandle(name, { create });
    return await lock(handle as unknown as Lockable);
  } catch (error) {
    throw error instanceof StorageError ? error : explain(error);
  }
}

/** La marca de FLAC se escribe recién al terminar: sin ella, el archivo quedó a medio hacer. */
export async function isComplete(name: string): Promise<boolean> {
  try {
    const handle = await (await folder()).getFileHandle(name);
    return (await (await handle.getFile()).slice(0, 4).text()) === "fLaC";
  } catch {
    return false;
  }
}

/** Borra lo que empieza con `prefix`, salvo `keep`. Es limpieza: si no se puede, se sigue igual. */
export async function removeOthers(prefix: string, keep: (name: string) => boolean) {
  try {
    const names: string[] = [];
    for await (const name of (await folder()).keys()) names.push(name);
    for (const name of names) {
      if (name.startsWith(prefix) && !keep(name)) await removeFile(name);
    }
  } catch {
    // Quedará para la próxima vez.
  }
}

export async function removeFile(name: string): Promise<void> {
  try {
    await (await folder()).removeEntry(name);
  } catch {
    // Si no estaba, ya está.
  }
}
