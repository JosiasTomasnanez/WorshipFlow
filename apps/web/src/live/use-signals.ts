import { useCallback, useEffect } from "react";
import type { Song } from "../song/demo";
import { useFrame } from "../ui/use-frame";
import { type Performed, signaler } from "./signaler";
import type { Stage } from "./stage";
import { ticker } from "./ticker";

/** Mientras se toca, les avisa a los otros programas. Con `null` no: al ensayar, la letra no se tiene que mover. */
export function useSignals(stage: Stage | null, performed: Performed | null) {
  const { song, whole, place = null } = performed ?? {};
  useEffect(() => {
    signaler.show(song && whole ? { song, whole, place } : null);
    ticker.show(song ?? null, performance.now());
    return () => {
      signaler.show(null);
      ticker.show(null, performance.now());
    };
  }, [song, whole, place]);
  const tick = useCallback(() => {
    if (!(signaler.wanted || ticker.wanted) || !stage) return;
    // Lo que se muestra es de este instante: la hora que va con eso es la de ahora.
    stage.view();
    const now = performance.now();
    signaler.tick(stage.shown, now);
    ticker.tick(stage.shown, now);
  }, [stage]);
  useFrame(tick);
  // Casi siempre el otro programa está adelante, y esta pantalla no se dibuja.
  useEffect(() => {
    if (!stage) return;
    const timer = setInterval(tick, 250);
    return () => clearInterval(timer);
  }, [tick, stage]);
}

/** Qué canción del repertorio es, contando solo las canciones: un momento no está en el otro programa. */
export function placeAmong(rows: readonly { moment?: unknown; song: Song | null }[], at: number) {
  if (!rows[at] || rows[at].moment) return null;
  return rows.slice(0, at + 1).filter(({ moment }) => !moment).length;
}
