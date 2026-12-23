import { useMemo, useRef } from "react";
import { Explained } from "../audio/explain";
import { MediaError } from "../audio/media";
import { Player } from "../audio/player";
import { keepFiles } from "../audio/storage";
import { NoSong } from "../no-song";
import type { Arrangement } from "../song/arrangement";
import { saveSong } from "../song/library";
import { arrangementOf, playing, type Recording, rearranged, toSong } from "../song/recording";
import { useSong } from "../song/use-songs";
import { LiveScreen } from "./live-screen";
import type { LoadDeck } from "./use-stage";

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
export const OwnLive = ({ id }: { id: string }) => <Own id={id} />;

/** La misma, pero para armar en qué partes se corta y en qué orden va. */
export const OwnParts = ({ id }: { id: string }) => <Own id={id} arrangeOnly />;

interface OwnProps {
  id: string;
  arrangeOnly?: boolean;
}

function Own({ id, arrangeOnly = false }: OwnProps) {
  const recording = useSong(id);
  if (recording === undefined) return null;
  if (recording === null) return <NoSong />;
  return <Ready recording={recording} arrangeOnly={arrangeOnly} />;
}

function Ready({ recording, arrangeOnly }: { recording: Recording; arrangeOnly: boolean }) {
  const latest = useRef(recording);
  const [song, saved, load] = useMemo(
    () => [toSong(recording), arrangementOf(recording), openTracks(recording)] as const,
    [recording],
  );
  const save = async (arrangement: Arrangement) => {
    latest.current = rearranged(latest.current, arrangement);
    return saveSong(latest.current).then(
      () => true,
      () => false,
    );
  };
  return (
    <LiveScreen
      song={song}
      saved={saved}
      save={save}
      load={load}
      remedy="Para recuperarla, volvé a cargar la canción."
      home
      adjust={`#ajustar/${recording.id}`}
      arrangeOnly={arrangeOnly}
    />
  );
}
