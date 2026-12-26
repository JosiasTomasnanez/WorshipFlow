import { useEffect, useMemo, useState } from "react";
import { NoSong } from "../no-song";
import { HYMN } from "../song/demo";
import { AS_RECORDED, type Manner, savedManner } from "../song/manner";
import { savedPace, savePace, slower, songIn } from "../song/rehearsal";
import type { Planned } from "../song/setlist";
import { useSetlists, useSong } from "../song/use-saved";
import { useHeldWorkshop } from "../song/workshop";
import { theHymn } from "./hymn";
import { LiveScreen } from "./live-screen";
import { ownSong } from "./own-song";
import type { Playable } from "./playable";

interface RehearsalScreenProps {
  id: string;
  /** El repertorio desde el que se vino: se ensaya como va ese día. */
  from: string;
}

/** Una canción, para ensayarla en casa. */
export function RehearsalScreen({ id: address, from }: RehearsalScreenProps) {
  const id = songIn(address);
  const recording = useSong(id);
  const setlists = useSetlists();
  const find = useMemo(() => {
    if (id === HYMN) return theHymn;
    return recording ? (manner: Manner) => ownSong(recording, manner) : null;
  }, [id, recording]);
  if (recording === undefined || setlists === null) return null;
  if (!find) return <NoSong />;
  const setlist = setlists.find((one) => from === `repertorio/${one.id}`);
  const entry = setlist?.entries.find(
    (entry): entry is Planned => "song" in entry && entry.song === id,
  );
  const usual = entry?.manner ?? (id === HYMN ? savedManner(HYMN) : recording?.manner);
  const back = setlist ? `#${from}` : id === HYMN ? "#pianista" : `#tocar/${id}`;
  return (
    <Ready id={id} usual={usual ?? AS_RECORDED} which={entry?.order} find={find} back={back} />
  );
}

interface ReadyProps {
  id: string;
  /** Cómo va cuando se la toca de verdad. */
  usual: Manner;
  which: string | undefined;
  find: (manner: Manner) => Playable;
  back: string;
}

function Ready({ id, usual, which, find, back }: ReadyProps) {
  useHeldWorkshop();
  const [pace, setPace] = useState(() => savedPace(id));
  const { shift, speed } = slower(usual, pace);
  const manner = useMemo(() => ({ shift, speed }), [shift, speed]);
  const playable = useMemo(() => find(manner), [find, manner]);
  // El taller la deja lista para la próxima vez, y borra las que ya no se ensayan.
  useEffect(() => savePace(id, pace, manner), [id, pace, manner]);
  const recorded = playable.recorded?.tempo ?? playable.song.tempo;
  return (
    <LiveScreen
      {...playable}
      which={which}
      home
      rehearsal={{ pace, usual, recorded, onPace: setPace, back }}
    />
  );
}
