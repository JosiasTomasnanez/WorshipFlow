import { Player } from "../audio/player";
import { demoSong } from "../song/demo";
import { prepareDemo } from "../song/prepare-demo";
import { LiveScreen } from "./live-screen";
import type { LoadDeck } from "./use-stage";

const song = demoSong("full");

const load: LoadDeck = async (context, { timeline }, onProgress, signal) => {
  const files = await prepareDemo(song, {
    onProgress: (done, total) =>
      onProgress({ text: `Preparando ${done} de ${total}`, done: done / total }),
    signal,
  });
  return Player.open({ context, timeline, files });
};

/** El modo pianista con el himno de ejemplo, tocado por el motor de verdad. */
export function DemoLive() {
  return <LiveScreen song={song} load={load} home />;
}
