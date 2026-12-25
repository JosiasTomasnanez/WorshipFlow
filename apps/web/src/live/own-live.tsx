import { useMemo, useState } from "react";
import { NoSong } from "../no-song";
import { library } from "../song/library";
import { AS_RECORDED, isRecorded, type Manner } from "../song/manner";
import type { Recording } from "../song/recording";
import { rehearsalOf } from "../song/rehearsal";
import { useSong } from "../song/use-saved";
import { useHeldWorkshop } from "../song/workshop";
import { LiveScreen } from "./live-screen";
import { ownSong } from "./own-song";

/** Una canción cargada por ustedes, lista para tocar. */
export function OwnLive({ id }: { id: string }) {
  const recording = useSong(id);
  if (recording === undefined) return null;
  return recording ? <Ready recording={recording} /> : <NoSong />;
}

function Ready({ recording }: { recording: Recording }) {
  useHeldWorkshop();
  const [manner, setManner] = useState(recording.manner ?? AS_RECORDED);
  const playable = useMemo(() => ownSong(recording, manner), [recording, manner]);
  const choose = (manner: Manner) => {
    setManner(manner);
    const kept = isRecorded(manner) ? undefined : manner;
    // Aunque no se pueda guardar, ahora se toca igual.
    library.change(recording.id, (now) => ({ ...now, manner: kept })).catch(() => {});
  };
  return <LiveScreen {...playable} home onManner={choose} rehearse={rehearsalOf(recording.id)} />;
}
