import { MediaError } from "../audio/media";
import type { Problem } from "../audio/media.worker";
import { Player, settled } from "../audio/player";
import { keepFiles, removeFile } from "../audio/storage";
import { saveArrangement, savedArrangement } from "../song/arrangement";
import { demoSong } from "../song/demo";
import { prepareDemo } from "../song/prepare-demo";
import { LiveScreen } from "./live-screen";
import type { LoadDeck } from "./opened";

const song = demoSong("full");

/** Con esto, la pista guardada no sirve más: se borra y se hace de nuevo. */
const RUINED: readonly Problem[] = ["damaged", "unreadable", "unsupported", "missing"];

let last: { player: Player; files: readonly string[] } | null = null;

async function remove(files: readonly string[], stems: readonly number[]) {
  // Mientras alguien la tenga abierta no se puede borrar.
  if (stems.length > 0) await settled();
  for (const stem of stems) await removeFile(files[stem] as string);
}

const load: LoadDeck = async (context, { timeline }, { onProgress, signal, aside }) => {
  void keepFiles();
  // Las que la vez pasada fallaron tocando.
  if (last) await remove(last.files, last.player.unreadable);
  const remade = new Set<number>();
  for (;;) {
    const files = await prepareDemo(song, {
      onProgress: (done, total) =>
        onProgress({ text: `Preparando ${done} de ${total} pistas`, done: done / total }),
      ...{ signal, aside },
    });
    try {
      const player = await Player.open({ context, timeline, files });
      last = { player, files };
      return player;
    } catch (error) {
      const stem =
        error instanceof MediaError && RUINED.includes(error.problem) ? error.stem : null;
      if (stem === null || remade.has(stem) || signal.aborted) throw error;
      remade.add(stem);
      await remove(files, [stem]);
    }
  }
};

/** El modo pianista con el himno de ejemplo, tocado por el motor de verdad. */
export function DemoLive() {
  return (
    <LiveScreen
      song={song}
      saved={savedArrangement(song)}
      save={(arrangement) => saveArrangement(song, arrangement)}
      load={load}
      remedy="Al volver a cargar la canción se arregla."
      home
    />
  );
}
