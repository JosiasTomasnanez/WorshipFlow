import { Explained } from "../audio/explain";
import { MediaError } from "../audio/media";
import { library } from "../song/library";
import { AS_RECORDED, inManner, type Manner } from "../song/manner";
import { arrangementOf, type Recording, rearranged, toSong } from "../song/recording";
import { tracksOf } from "../song/tracks";
import { loadTracks } from "./load-tracks";
import type { LoadDeck } from "./opened";
import type { Playable } from "./playable";

/** Si fallan todas, la canción no tiene arreglo. Lo demás se explica igual que siempre. */
const LOST = new Set(["damaged", "unreadable", "unsupported", "missing"]);

/** Abre las pistas de una canción cargada. Si alguna no se puede leer, las demás suenan igual. */
export function openTracks(
  recording: Pick<Recording, "tracks">,
  manner: Manner = AS_RECORDED,
): LoadDeck {
  const tracks = tracksOf(recording);
  const load = loadTracks(tracks, manner);
  return async (...how) => {
    if (tracks.stems.length === 0) {
      throw new Explained("Están todas las pistas apagadas. Prendé alguna en «Ajustar».");
    }
    try {
      return await load(...how);
    } catch (error) {
      if (error instanceof MediaError && LOST.has(error.problem)) {
        throw new Explained(
          "No se pudo leer ninguna pista de esta canción. Borrala en «Ajustar» y volvé a cargarla.",
        );
      }
      throw error;
    }
  };
}

/** Una canción cargada por ustedes, lista para tocar. */
export function ownSong(
  recording: Recording,
  manner: Manner = recording.manner ?? AS_RECORDED,
): Playable {
  const { id } = recording;
  const recorded = toSong(recording);
  return {
    ...{ recorded, manner },
    song: inManner(recorded, manner),
    saved: arrangementOf(recording),
    save: (arrangement) =>
      library
        .change(id, (now) => rearranged(now, arrangement))
        .then(
          () => true,
          () => false,
        ),
    load: openTracks(recording, manner),
    remedy: "Para recuperarla, volvé a cargar la canción.",
    adjust: `#ajustar/${id}`,
  };
}
