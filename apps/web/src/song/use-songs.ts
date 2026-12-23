import { useEffect, useState } from "react";
import { allSongs, findSong, knownSongs } from "./library";
import type { Recording } from "./recording";

/** Si el navegador no contesta, se sigue sin la lista. */
const PATIENCE = 1500;

/** Las canciones de este equipo. `null` es que todavía no se sabe. */
export function useSongs(): readonly Recording[] | null {
  const [songs, setSongs] = useState(knownSongs);
  useEffect(() => {
    let gone = false;
    const show = (found: readonly Recording[]) => {
      if (!gone) setSongs(found);
    };
    // En una ventana de incógnito puede no haber dónde guardar: se usa igual, sin canciones propias.
    allSongs().then(show, () => show([]));
    const late = setTimeout(() => setSongs((now) => now ?? []), PATIENCE);
    return () => {
      gone = true;
      clearTimeout(late);
    };
  }, []);
  return songs;
}

/** Una canción por su nombre interno. `undefined` es que se la está buscando, y `null` que no está. */
export function useSong(id: string): Recording | null | undefined {
  const [song, setSong] = useState<Recording | null | undefined>();
  useEffect(() => {
    let gone = false;
    const show = (found: Recording | null) => {
      if (!gone) setSong(found);
    };
    findSong(id).then(show, () => show(null));
    return () => {
      gone = true;
    };
  }, [id]);
  return song;
}
