import { saveArrangement, savedArrangement } from "../song/arrangement";
import { demoSong, HYMN } from "../song/demo";
import { inManner, type Manner, savedManner } from "../song/manner";
import { HYMN_TRACKS } from "../song/tracks";
import { loadTracks } from "./load-tracks";
import type { Playable } from "./playable";

const recorded = demoSong("full");
/** Una por cada tono y tempo. Mientras sea la misma, no hace falta abrirla de nuevo. */
const known = new Map<string, Pick<Playable, "song" | "load" | "manner">>();

function versionIn(manner: Manner) {
  const name = `${manner.shift} ${manner.speed}`;
  const found = known.get(name) ?? {
    song: inManner(recorded, manner),
    load: loadTracks(HYMN_TRACKS, manner),
    manner,
  };
  known.set(name, found);
  return found;
}

/** El himno de ejemplo, tocado por el motor de verdad. */
export const theHymn = (manner: Manner = savedManner(HYMN)): Playable => ({
  ...versionIn(manner),
  recorded,
  saved: savedArrangement(recorded),
  save: (arrangement) => saveArrangement(recorded, arrangement),
  remedy: "Al volver a cargar la canción se arregla.",
});
