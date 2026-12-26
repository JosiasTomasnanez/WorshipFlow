import { useEffect, useState } from "react";
import { library } from "../song/library";
import { allOf, type Distant } from "./batches";
import {
  bring,
  DriveError,
  type DriveFile,
  type DriveProblem,
  type Folder,
  look,
  missing,
  noteBrought,
  savedFolder,
} from "./drive";

export type Inside =
  | { step: "looking" }
  | { step: "failed"; problem: DriveProblem }
  /** `all` son los que hay en la carpeta, y `fresh` los que faltan en este equipo. */
  | { step: "seen"; name: string; all: readonly DriveFile[]; fresh: readonly DriveFile[] };

async function compare(folder: Folder, signal: AbortSignal): Promise<Inside> {
  try {
    const [{ name, files }, songs] = await Promise.all([look(folder, signal), library.all()]);
    const here = new Set(songs.map(({ id }) => id));
    const same = (zip: DriveFile) => allOf(songs, { files: [], zip }) !== null;
    return { step: "seen", name, all: files, fresh: missing(files, here, same) };
  } catch (error) {
    signal.throwIfAborted();
    return { step: "failed", problem: error instanceof DriveError ? error.problem : "unknown" };
  }
}

/** Qué hay en la carpeta, comparado con lo de este equipo. Se vuelve a mirar cada vez que cambia `turn`. */
export function useInside(folder: Folder, turn: number): Inside {
  const [inside, setInside] = useState<Inside>({ step: "looking" });
  // biome-ignore lint/correctness/useExhaustiveDependencies: con otro turno se mira de nuevo.
  useEffect(() => {
    const leaving = new AbortController();
    setInside({ step: "looking" });
    compare(folder, leaving.signal).then(setInside, () => {
      // Se fueron antes de que contestara.
    });
    return () => leaving.abort();
  }, [folder, turn]);
  return inside;
}

/** Los elegidos, para que se los traiga de a uno. */
export const distant = (files: readonly DriveFile[], { key }: Folder): Distant[] =>
  files.map((file) => ({
    name: file.name,
    size: file.size,
    bring: (options) => bring(file, key, options),
    onLoaded: (songs) => noteBrought(file, songs),
  }));

/** En el inicio alcanza con mirar una vez: si agregan algo mientras tanto, aparece la próxima. */
let news: Promise<number> | null = null;
/** Conectaron otra, o trajeron las que había. */
export const forgetNews = () => {
  news = null;
};

/** Cuántas hay para traer. Cero si no hay carpeta, si no hay internet o si todavía no contestó. */
export function useFolderNews(): number {
  const [count, setCount] = useState(0);
  useEffect(() => {
    const folder = savedFolder();
    if (!folder || !navigator.onLine) return;
    let here = true;
    news ??= compare(folder, new AbortController().signal).then((inside) =>
      inside.step === "seen" ? inside.fresh.length : 0,
    );
    news.then((count) => here && setCount(count));
    return () => {
      here = false;
    };
  }, []);
  return count;
}
