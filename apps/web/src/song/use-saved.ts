import { useEffect, useState } from "react";
import { library } from "./library";
import type { Recording } from "./recording";
import type { Setlist } from "./setlist";
import { setlists } from "./setlists";
import type { Shelf } from "./store";

/** Si el navegador no contesta, se sigue sin la lista. */
const PATIENCE = 1500;

/** Todos los de este equipo. `null` es que todavía no se sabe. */
function useAll<T extends { id: string }>(shelf: Shelf<T>): readonly T[] | null {
  const [all, setAll] = useState(shelf.known);
  useEffect(() => {
    let gone = false;
    const show = (found: readonly T[]) => {
      if (!gone) setAll(found);
    };
    // En una ventana de incógnito puede no haber dónde guardar: se usa igual, sin nada propio.
    shelf.all().then(show, () => show([]));
    const late = setTimeout(() => setAll((now) => now ?? []), PATIENCE);
    return () => {
      gone = true;
      clearTimeout(late);
    };
  }, [shelf]);
  return all;
}

/** Uno por su nombre interno. `undefined` es que se lo está buscando, y `null` que no está. */
function useOne<T extends { id: string }>(shelf: Shelf<T>, id: string): T | null | undefined {
  const [one, setOne] = useState<T | null | undefined>();
  useEffect(() => {
    let gone = false;
    const show = (found: T | null) => {
      if (!gone) setOne(found);
    };
    shelf.find(id).then(show, () => show(null));
    return () => {
      gone = true;
    };
  }, [shelf, id]);
  return one;
}

export const useSongs = () => useAll<Recording>(library);
export const useSong = (id: string) => useOne<Recording>(library, id);
export const useSetlists = () => useAll<Setlist>(setlists);
export const useSetlist = (id: string) => useOne<Setlist>(setlists, id);
