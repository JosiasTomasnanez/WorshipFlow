import { useCallback, useRef, useState } from "react";
import type { Setlist } from "../song/setlist";
import { setlists } from "../song/setlists";

/** La dirección para empezar uno. Recién con el primer cambio pasa a existir. */
export const NEW = "#repertorio/nuevo";

/** Cambia algo del repertorio. Lo que devuelva se guarda solo. */
export type EditSetlist = (change: (now: Setlist) => Setlist) => void;

/** Un repertorio mientras se lo arma: cada cambio queda guardado en el momento. */
export function useSetlistEdit(loaded: Setlist) {
  const [setlist, setSetlist] = useState(loaded);
  const [unsaved, setUnsaved] = useState(false);
  const latest = useRef(loaded);
  const removed = useRef(false);
  const edit: EditSetlist = useCallback((change) => {
    const next = change(latest.current);
    // Lo que quedó escribiéndose cuando se lo borró no lo puede traer de vuelta.
    if (next === latest.current || removed.current) return;
    latest.current = next;
    setSetlist(next);
    // Al volver a esta pantalla tiene que ser este, y no otro nuevo.
    if (location.hash === NEW) history.replaceState(history.state, "", `#repertorio/${next.id}`);
    setlists.put(next).then(
      () => setUnsaved(false),
      () => setUnsaved(true),
    );
  }, []);
  const forget = () => {
    removed.current = true;
  };
  return { setlist, unsaved, edit, forget };
}
