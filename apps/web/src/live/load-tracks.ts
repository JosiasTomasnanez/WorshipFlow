import { MediaError } from "../audio/media";
import type { Problem } from "../audio/media.worker";
import { Player, settled } from "../audio/player";
import { keepFiles, removeFile } from "../audio/storage";
import type { Manner } from "../song/manner";
import { canRemake, prepareTracks, type Tracks } from "../song/tracks";
import { speechFor } from "../voice/speech";
import type { LoadDeck } from "./opened";

/** Con esto, el archivo guardado no sirve más. */
const RUINED = new Set<Problem>(["damaged", "unreadable", "unsupported", "missing"]);

async function remove(files: readonly string[]) {
  // Mientras alguien lo tenga abierto no se puede borrar.
  if (files.length > 0) await settled();
  for (const file of files) await removeFile(file);
}

/**
 * Abre las pistas de una canción, y antes hace lo que falte para tocarla así. Lo que se haya arruinado se hace
 * de nuevo; si es una pista que cargó la persona, suenan las demás.
 */
export function loadTracks(tracks: Tracks, manner: Manner): LoadDeck {
  const remakeable = (file: string) => canRemake(tracks, file);
  let last: { player: Player; files: readonly string[] } | null = null;
  return async (context, song, { onProgress, signal, aside }) => {
    const { timeline } = song;
    void keepFiles();
    const spoken = speechFor(context, song);
    // Lo que la vez pasada falló tocando.
    if (last) {
      const { player, files } = last;
      await remove(player.unreadable.map((stem) => files[stem] as string).filter(remakeable));
    }
    const remade = new Set<string>();
    let anyway = false;
    for (;;) {
      const how = { onProgress, signal, aside };
      const { files, incomplete } = await prepareTracks(tracks, manner, how);
      anyway ||= incomplete || !files.some(remakeable);
      try {
        const speech = await spoken;
        const player = await Player.open({ context, timeline, files, anyway, speech });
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
