import { useMemo, useState } from "react";
import { NoSong } from "../no-song";
import { library } from "../song/library";
import { AS_RECORDED, isRecorded, type Manner } from "../song/manner";
import type { Recording } from "../song/recording";
import { useSong } from "../song/use-saved";
import { useHeldWorkshop } from "../song/workshop";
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
  useHeldWorkshop();
  const [manner, setManner] = useState(recording.manner ?? AS_RECORDED);
  const playable = useMemo(() => ownSong(recording, manner), [recording, manner]);
  const choose = (manner: Manner) => {
    setManner(manner);
    const kept = isRecorded(manner) ? undefined : manner;
    // Aunque no se pueda guardar, ahora se toca igual.
    library.change(recording.id, (now) => ({ ...now, manner: kept })).catch(() => {});
  };
  return <LiveScreen {...playable} home arrangeOnly={arrangeOnly} onManner={choose} />;
}
