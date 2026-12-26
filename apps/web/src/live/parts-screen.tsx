import { useState } from "react";
import { NoSong } from "../no-song";
import { USUAL } from "../song/arrangements";
import { HYMN } from "../song/demo";
import type { Recording } from "../song/recording";
import { lastingName, type Setlist, usedElsewhere } from "../song/setlist";
import { setlists } from "../song/setlists";
import { useAllSetlists, useSong } from "../song/use-saved";
import { useHeldWorkshop } from "../song/workshop";
import { theHymn } from "./hymn";
import { LiveScreen } from "./live-screen";
import { ownSong } from "./own-song";

/** Los que no tienen un nombre interno que sirva en una dirección. */
const NAMES = { hymn: "himno", usual: USUAL.toLowerCase() };

/** Un renglón de un repertorio. */
interface Place {
  setlist: string;
  entry: string;
}

/**
 * La dirección para armar un orden de una canción. Sin decir cuál, es el de siempre. Si es para un repertorio, al
 * terminar queda puesto en ese renglón.
 */
export const arrangeAt = (song: string, which?: string, place?: Place) =>
  ["#partes", song === HYMN ? NAMES.hymn : song, which ?? NAMES.usual]
    .concat(place ? [place.setlist, place.entry] : [])
    .join("/");

interface PartsScreenProps {
  id: string;
  /** El resto de la dirección. Si no hay nada más, es para cortar las partes. */
  from: string;
}

/** Solo para armar en qué partes se corta una canción y en qué orden va: al terminar se vuelve. */
export function PartsScreen({ id, from }: PartsScreenProps) {
  const [which = "", list = "", entry = ""] = from.split("/");
  const recording = useSong(id);
  const all = useAllSetlists();
  if (recording === undefined || !all) return null;
  if (!recording && id !== NAMES.hymn) return <NoSong />;
  return (
    <Ready
      recording={recording}
      which={which === NAMES.usual ? undefined : which || undefined}
      cutting={!which}
      setlist={all.find((one) => one.id === list) ?? null}
      used={usedElsewhere(all, list, entry)}
      entry={entry}
    />
  );
}

interface ReadyProps {
  /** `null` es el himno. */
  recording: Recording | null;
  which: string | undefined;
  cutting: boolean;
  setlist: Setlist | null;
  used: ReadonlySet<string>;
  entry: string;
}

function Ready({ recording, which, cutting, setlist, used, entry }: ReadyProps) {
  useHeldWorkshop();
  const [playable] = useState(() => {
    const planned = setlist?.entries.find(({ id }) => id === entry);
    const manner = planned && "song" in planned ? planned.manner : undefined;
    return recording ? ownSong(recording, manner) : theHymn(manner);
  });
  return (
    <LiveScreen
      {...playable}
      home
      which={which}
      only={{
        first: cutting ? "parts" : "order",
        back: setlist ? `#repertorio/${setlist.id}` : (playable.adjust ?? "#inicio"),
      }}
      {...(setlist && {
        setlist: { id: setlist.id, name: lastingName(setlist), used },
        onOrder: (order) =>
          setlists.change(setlist.id, (now) => ({
            ...now,
            entries: now.entries.map((one) =>
              one.id === entry && "song" in one ? { ...one, order } : one,
            ),
          })),
      })}
    />
  );
}
