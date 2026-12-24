import { Explained } from "../audio/explain";
import { MediaError } from "../audio/media";
import type { Problem } from "../audio/media.worker";
import { Player, settled } from "../audio/player";
import { NoRoom } from "../audio/room";
import { keepFiles, removeFile } from "../audio/storage";
import { isRecorded, type Manner } from "../song/manner";
import { canRemake, prepareTracks, type Tracks } from "../song/tracks";
import type { LoadDeck } from "./opened";

/** Con esto, el archivo guardado no sirve más. */
const RUINED = new Set<Problem>(["damaged", "unreadable", "unsupported", "missing"]);

async function remove(files: readonly string[]) {
  // Mientras alguien lo tenga abierto no se puede borrar.
  if (files.length > 0) await settled();
  for (const file of files) await removeFile(file);
}

/** Lo que no entra es la versión en otro tono: como se grabó se puede tocar igual. */
export function unprepared(error: unknown): unknown {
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
 * Abre las pistas de una canción, y antes hace lo que falte para tocarla así. Lo que se haya arruinado se hace
 * de nuevo; si es una pista que cargó la persona, suenan las demás.
 */
export function loadTracks(tracks: Tracks, manner: Manner): LoadDeck {
  const remakeable = (file: string) => canRemake(tracks, file);
  let last: { player: Player; files: readonly string[] } | null = null;
  return async (context, { timeline }, { onProgress, signal, aside }) => {
    void keepFiles();
    // Lo que la vez pasada falló tocando.
    if (last) {
      const { player, files } = last;
      await remove(player.unreadable.map((stem) => files[stem] as string).filter(remakeable));
    }
    const remade = new Set<string>();
    let anyway = false;
    for (;;) {
      const { files, incomplete } = await prepareTracks(tracks, manner, {
        ...{ onProgress, signal, aside },
      }).catch((error) => {
        throw isRecorded(manner) ? error : unprepared(error);
      });
      anyway ||= incomplete || !files.some(remakeable);
      try {
        const player = await Player.open({ context, timeline, files, anyway });
        last = { player, files };
        return player;
      } catch (error) {
        const ruined = error instanceof MediaError && RUINED.has(error.problem);
        const file = ruined && error.stem !== null ? files[error.stem] : undefined;
        if (file === undefined || anyway || signal.aborted) throw error;
        if (remakeable(file) && !remade.has(file)) {
          remade.add(file);
          await remove([file]);
        } else if (tracks.record) throw error;
        else anyway = true;
      }
    }
  };
}
