/** De dónde salen las pistas de cada canción, y qué hay que hacer antes de tocarla. */
import { Explained } from "../audio/explain";
import { MediaError } from "../audio/media";
import { NoRoom } from "../audio/room";
import { removeFile } from "../audio/storage";
import { demoSong } from "./demo";
import { isRecorded, type Manner } from "./manner";
import { demoFiles, type PrepareOptions, prepareDemo } from "./prepare-demo";
import { playing, type Recording } from "./recording";
import { makeVersions, type Stem, VERSIONS } from "./versions";

export interface Tracks {
  /** Las de la grabación, en el orden en que se tocan. */
  stems: readonly Stem[];
  /** Si no las cargó nadie porque las hace la app, cómo las hace. */
  record?: (options: PrepareOptions) => Promise<unknown>;
}

export const tracksOf = (recording: Pick<Recording, "tracks">): Tracks => ({
  stems: playing(recording),
});

const hymn = demoSong("full");
export const HYMN_TRACKS: Tracks = {
  stems: demoFiles(hymn).map((file, index) => ({ file, kind: hymn.stems[index]?.kind ?? "" })),
  record: (options) => prepareDemo(hymn, options),
};

/** Si ese archivo se puede hacer de nuevo. Una pista que cargó la persona, no. */
export const canRemake = ({ record }: Tracks, file: string) =>
  record !== undefined || file.startsWith(VERSIONS);

/** Qué se está haciendo, y cuánto va de 0 a 1. */
export interface Progress {
  text: string;
  done: number;
}

interface PrepareTracksOptions {
  onProgress?(progress: Progress): void;
  signal?: AbortSignal | undefined;
  /** De a una, sin apuro: hay otra canción sonando. */
  aside?: boolean | undefined;
}

const making = ({ shift, speed }: Manner) =>
  shift === 0
    ? "Preparando el nuevo tempo"
    : speed === 1
      ? "Preparando el nuevo tono"
      : "Preparando el nuevo tono y tempo";

/** Lo que no entra es la versión en otro tono: como se grabó se puede tocar igual. */
function unprepared(error: unknown): unknown {
  const way = "Borrá algo, o tocala como se grabó.";
  if (error instanceof NoRoom) {
    return new Explained(`Para tocarla así hacen falta unos ${error.needed} MB libres. ${way}`);
  }
  if (error instanceof MediaError && error.problem === "full") {
    return new Explained(`Se llenó este equipo antes de terminar de prepararla. ${way}`);
  }
  return error;
}

/**
 * Deja en el equipo todo lo que hace falta para tocarla así. Devuelve los archivos que se tocan, y si hay
 * alguno que no se pudo hacer porque la pista de la grabación no se puede leer.
 */
export async function prepareTracks(
  { stems, record }: Tracks,
  manner: Manner,
  { onProgress, ...options }: PrepareTracksOptions = {},
): Promise<{ files: string[]; incomplete: boolean }> {
  for (let again = false; ; again = true) {
    await record?.({
      ...options,
      onProgress: (done, total) =>
        onProgress?.({ text: `Preparando ${done} de ${total} pistas`, done: done / total }),
    });
    if (isRecorded(manner)) return { files: stems.map(({ file }) => file), incomplete: false };
    const { files, spoiled } = await makeVersions(stems, manner, {
      ...options,
      onProgress: (done) => onProgress?.({ text: making(manner), done }),
    }).catch((error) => {
      throw unprepared(error);
    });
    // Si la pista arruinada la hace la app, se la hace de nuevo. Si no, se toca sin ella.
    if (!record || again || spoiled.length === 0) return { files, incomplete: spoiled.length > 0 };
    for (const file of spoiled) await removeFile(file);
  }
}
