import { Player } from "../audio/player";
import { demoSong } from "../song/demo";
import { prepareDemo } from "../song/prepare-demo";
import { LiveScreen } from "./live-screen";
import type { LoadDeck } from "./use-stage";

const song = demoSong("full");

const load: LoadDeck = async (context, _, onProgress) => {
  const files = await prepareDemo(song, {
    onProgress: (done, total) => onProgress(`Preparando ${done} de ${total}`),
  });
  const player = await Player.open({ context, timeline: song.timeline, files });
  return { deck: player, close: () => player.close() };
};

/** El modo pianista con el himno de ejemplo, tocado por el motor de verdad. */
export function DemoLive() {
  return <LiveScreen song={song} load={load} home />;
}
