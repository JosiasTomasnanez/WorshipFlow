import { useMemo, useState } from "react";
import type { Song } from "../song/demo";
import { type Notes, noted, savedNotes, saveNotes } from "../song/notes";

/** Lo anotado en una canción, y la canción con eso puesto. */
export function useNotes(song: Song) {
  const [notes, setNotes] = useState(() => savedNotes(song.id));
  const shown = useMemo(() => noted(song, notes), [song, notes]);
  return {
    notes,
    shown,
    onNotes(next: Notes) {
      setNotes(next);
      saveNotes(song.id, next);
    },
  };
}
