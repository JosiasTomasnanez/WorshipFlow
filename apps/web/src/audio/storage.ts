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

const PROBLEMS: Record<string, StorageProblem> = {
  NotFoundError: "missing",
  NoModificationAllowedError: "busy",
  QuotaExceededError: "full",
};

function explain(error: unknown): StorageError {
  const name = error instanceof DOMException ? error.name : "";
  return new StorageError(PROBLEMS[name] ?? "blocked", null, String(error));
}

async function folder(): Promise<FileSystemDirectoryHandle> {
  const root = await navigator.storage.getDirectory();
  return root.getDirectoryHandle(FOLDER, { create: true });
}

/** Solo desde un hilo aparte: en la pantalla el navegador no lo permite. */
export async function openFile(name: string, create: boolean): Promise<OpenFile> {
  try {
    const handle = await (await folder()).getFileHandle(name, { create });
    const access = handle as unknown as { createSyncAccessHandle(): Promise<OpenFile> };
    return await access.createSyncAccessHandle();
  } catch (error) {
    throw explain(error);
  }
}

export async function fileSize(name: string): Promise<number | null> {
  try {
    const handle = await (await folder()).getFileHandle(name);
    return (await handle.getFile()).size;
  } catch {
    return null;
  }
}

export async function removeFile(name: string): Promise<void> {
  try {
    await (await folder()).removeEntry(name);
  } catch {
    // Si no estaba, ya está.
  }
}
