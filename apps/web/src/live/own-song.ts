import { Explained } from "../audio/explain";
import { MediaError } from "../audio/media";
import { Player } from "../audio/player";
import { keepFiles } from "../audio/storage";
import { saveSong } from "../song/library";
import { arrangementOf, playing, type Recording, rearranged, toSong } from "../song/recording";
import type { LoadDeck } from "./opened";
import type { Playable } from "./playable";

/** Si fallan todas, la canción no tiene arreglo. Lo demás se explica igual que siempre. */
const LOST = new Set(["damaged", "unreadable", "unsupported", "missing"]);

/** Abre las pistas de una canción cargada. Si alguna no se puede leer, las demás suenan igual. */
export const openTracks =
  (recording: Pick<Recording, "tracks">): LoadDeck =>
  async (context, { timeline }) => {
    void keepFiles();
    const files = playing(recording).map(({ file }) => file);
    if (files.length === 0) {
      throw new Explained("Están todas las pistas apagadas. Prendé alguna en «Ajustar».");
    }
    try {
      return await Player.open({ context, timeline, files, anyway: true });
    } catch (error) {
      if (error instanceof MediaError && LOST.has(error.problem)) {
        throw new Explained(
          "No se pudo leer ninguna pista de esta canción. Borrala en «Ajustar» y volvé a cargarla.",
        );
      }
      throw error;
    }
  };

/** Una canción cargada por ustedes, lista para tocar. */
export function ownSong(recording: Recording): Playable {
  let latest = recording;
  return {
    song: toSong(recording),
    saved: arrangementOf(recording),
    save(arrangement) {
      latest = rearranged(latest, arrangement);
      return saveSong(latest).then(
        () => true,
        () => false,
      );
    },
    load: openTracks(recording),
    remedy: "Para recuperarla, volvé a cargar la canción.",
    adjust: `#ajustar/${recording.id}`,
  };
}
