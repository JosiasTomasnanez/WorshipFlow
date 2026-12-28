import { useCallback, useEffect, useRef, useState } from "react";
import { forgetUnfinished } from "../song/arrangements";
import { editing } from "../song/editing";
import { outlinesOf, saveSong } from "../song/library";
import type { Outlines, Recording } from "../song/recording";

/** Cambia algo de la canción. Lo que devuelva se guarda solo. */
export type Edit = (change: (now: Recording, outlines: Outlines) => Recording) => void;

/** Una canción mientras se la corrige: cada cambio queda guardado en el momento. */
export function useRecording(loaded: Recording) {
  const [recording, setRecording] = useState(loaded);
  /** El dibujo de cada pista, para rehacer lo que dependa de él. `null` es que todavía no llegó. */
  const [outlines, setOutlines] = useState<Outlines | null>(null);
  const [unsaved, setUnsaved] = useState(false);
  const latest = useRef(loaded);
  const removed = useRef(false);

  useEffect(() => {
    let news = false;
    outlinesOf(loaded.id).then(
      (all) => news || setOutlines(all),
      () => setOutlines((now) => now ?? []),
    );
    return editing(loaded.id, {
      now: () => latest.current,
      adopt(recording, outlines) {
        news = true;
        latest.current = recording;
        setRecording(recording);
        setOutlines(outlines);
      },
    });
  }, [loaded.id]);

  const edit: Edit = useCallback(
    (change) => {
      const next = change(latest.current, outlines ?? []);
      // Lo que quedó escribiéndose cuando se la borró no la puede traer de vuelta.
      if (next === latest.current || removed.current) return;
      const { first, bars, tempo } = latest.current;
      // Lo que quedó a medio armar hablaba de otros compases.
      if (next.first !== first || next.bars !== bars || next.tempo !== tempo) {
        forgetUnfinished(next.id);
      }
      latest.current = next;
      setRecording(next);
      saveSong(next).then(
        () => setUnsaved(false),
        () => setUnsaved(true),
      );
    },
    [outlines],
  );
  const forget = () => {
    removed.current = true;
  };
  return { recording, outlines, unsaved, edit, forget };
}
