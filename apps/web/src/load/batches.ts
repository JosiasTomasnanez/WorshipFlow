/** Reparte lo que se eligió en tandas, para no abrirlo todo junto. */
import type { Recording, Source } from "../song/recording";
import { type Chosen, isLitter, isWholeZip, last } from "./collect";

type Zip = Pick<Source, "name" | "size">;

export interface Batch {
  files: readonly Chosen[];
  /** El ZIP, si es uno solo: con esto se sabe si ya se lo cargó. */
  zip: Zip | null;
  /** Si está en otro lado, cómo traerlo. Se lo trae recién cuando le toca. */
  distant?: Distant;
}

/** Un ZIP que todavía no está en este equipo. */
export interface Distant extends Zip {
  /** Cómo se llama la canción, si se sabe. Si no, sale del nombre del ZIP. */
  title?: string;
  /** Ya eligieron traerla sabiendo que acá hay otra: no se vuelve a preguntar. */
  replace?: boolean;
  bring: (options: { signal: AbortSignal; onProgress: (part: number) => void }) => Promise<File>;
  /** Ya está cargado: estas son las canciones que traía. */
  onLoaded: (songs: readonly string[]) => void;
}

/** No se pudo llegar a donde está. */
export class Unreached extends Error {
  /** Con las que siguen pasaría lo mismo. */
  readonly ends: boolean;

  constructor(message: string, ends: boolean) {
    super(message);
    this.ends = ends;
  }
}

export const fromAfar = (distant: Distant): Batch => ({
  files: [],
  zip: { name: distant.name, size: distant.size },
  distant,
});

/**
 * Cada ZIP va por su cuenta. Si están en la nube, el celular baja cada uno recién cuando se lo abre: todos juntos
 * serían varios gigas antes de empezar con la primera. Lo demás puede ser de una misma canción, y va junto.
 */
export function batches(chosen: readonly Chosen[]): Batch[] {
  const files = chosen.filter(({ path }) => !isLitter(path));
  const together = files.filter(({ path }) => !isWholeZip(path));
  const alone = files.filter(({ path }) => isWholeZip(path));
  return [
    ...(together.length > 0 ? [{ files: together, zip: null }] : []),
    ...alone.map((one) => ({
      files: [one],
      zip: { name: last(one.path), size: one.file.size },
    })),
  ];
}

/** Bajar dos veces lo mismo le agrega un número: «Digno (1).zip». */
const mark = ({ name, size }: Zip) => `${size} ${name.replace(/\s*\(\d+\)(?=\.zip$)/i, "")}`;

/** La canción `at` de un ZIP, si ya está en el equipo. */
export const loaded = (songs: readonly Recording[], zip: Zip | null, at: number) =>
  songs.find(({ source }) => zip && source && source.at === at && mark(source) === mark(zip));

/** Todas las de un ZIP, sin abrirlo. `null` si falta alguna. */
export function allOf(songs: readonly Recording[], { zip }: Batch): Recording[] | null {
  const [any] = songs.filter(({ source }) => zip && source && mark(source) === mark(zip));
  if (!any?.source) return null;
  const all = Array.from({ length: any.source.of }, (_, at) => loaded(songs, zip, at));
  return all.every((one) => one !== undefined) ? all : null;
}
