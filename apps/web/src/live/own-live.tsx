import { useMemo } from "react";
import { NoSong } from "../no-song";
import type { Recording } from "../song/recording";
import { useSong } from "../song/use-saved";
import { LiveScreen } from "./live-screen";
import { ownSong } from "./own-song";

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
  const playable = useMemo(() => ownSong(recording), [recording]);
  return <LiveScreen {...playable} home arrangeOnly={arrangeOnly} />;
}
