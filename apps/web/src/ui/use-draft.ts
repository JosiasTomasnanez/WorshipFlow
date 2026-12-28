import { useCallback, useEffect, useRef, useState } from "react";

/** Cambia algo de lo que se está armando. */
export type Change<Draft> = (change: (now: Draft) => Draft) => void;

/** Dónde queda lo que todavía no se armó. */
interface Desk<Draft> {
  draftOf(id: string): Draft | null;
  keepDraft(id: string, draft: Draft | null): void;
}

/** Milisegundos sin tocar nada para guardarlo. */
const PAUSE = 400;

/**
 * Lo que se está escribiendo. Queda guardado aunque se cierre la app, hasta que la canción se arma. `built` es cómo
 * estaba, si ya se había armado.
 */
export function useDraft<Draft>(
  id: string,
  { draftOf, keepDraft }: Desk<Draft>,
  built: () => Draft | null,
) {
  const [first] = useState(() => {
    const left = draftOf(id);
    return { left, draft: left ?? built() };
  });
  const [draft, setDraft] = useState(first.draft);
  /** Quedó sin armar de otra vez. */
  const [left, setLeft] = useState(first.left !== null);
  const latest = useRef(draft);
  const kept = useRef(draft);

  const keep = useRef(() => {
    if (latest.current === kept.current) return;
    kept.current = latest.current;
    keepDraft(id, latest.current);
  });
  // biome-ignore lint/correctness/useExhaustiveDependencies: se cuenta desde el último cambio.
  useEffect(() => {
    const pause = setTimeout(keep.current, PAUSE);
    return () => clearTimeout(pause);
  }, [draft]);
  useEffect(() => {
    // En un celu, cerrar la app o pasar a otra solo avisa así.
    const leave = () => document.visibilityState === "hidden" && keep.current();
    document.addEventListener("visibilitychange", leave);
    return () => {
      document.removeEventListener("visibilitychange", leave);
      keep.current();
    };
  }, []);

  const put = useCallback((next: Draft | null) => {
    latest.current = next;
    setDraft(next);
  }, []);
  const change: Change<Draft> = useCallback(
    (change) => {
      // Lo que quedó escribiéndose cuando se la armó no puede dejar otra vez algo pendiente.
      if (latest.current) put(change(latest.current));
    },
    [put],
  );
  /** Tira lo que se escribió. Si la canción ya existía, vuelve a como está armada. */
  const discard = () => {
    const before = built();
    put(before);
    kept.current = before;
    keepDraft(id, null);
    setLeft(false);
  };
  /** Ya está armada. */
  const forget = () => {
    latest.current = null;
    kept.current = null;
    keepDraft(id, null);
  };
  return { draft, left, latest, begin: put, change, discard, forget };
}
