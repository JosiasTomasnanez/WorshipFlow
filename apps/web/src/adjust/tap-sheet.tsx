import { RotateCcw } from "lucide-react";
import { useState } from "react";
import { FEWEST_TAPS, pulse, type Tempo, tapped } from "../song/grid";
import { Button } from "../ui/button";
import { Sheet } from "../ui/sheet";
import { SMALL } from "./card";
import type { Listen } from "./use-listen";

/** Más separados que esto, en segundos, no son dos golpes seguidos: se empezó de nuevo. */
const LOST = 2.2;

interface TapSheetProps {
  listen: Listen;
  /** El compás que tiene, para saber si se marcan negras o de a tres corcheas. */
  like: Tempo;
  onDone: (taps: readonly number[]) => void;
  onClose: () => void;
}

/** Marcar el pulso con el dedo, sin click que distraiga. */
export function TapSheet({ listen, like, onDone, onClose }: TapSheetProps) {
  const [taps, setTaps] = useState<readonly number[]>([]);
  const { loading, problem, on, seconds, band } = listen;
  const enough = taps.length >= FEWEST_TAPS;
  const tempo = tapped(taps, like);
  const tap = () => {
    if (!on) return band(seconds());
    if (loading) return;
    const now = seconds();
    const last = taps.at(-1) ?? now;
    setTaps(now - last > LOST || now < last ? [now] : [...taps, now]);
  };
  const status = !on
    ? "Tocá para que suene"
    : loading
      ? loading
      : taps.length === 0
        ? "Tocá en el uno"
        : enough
          ? `${taps.length} golpes`
          : `Faltan ${FEWEST_TAPS - taps.length}`;
  return (
    <Sheet
      title="Marcar el pulso"
      detail="Escuchá y empezá a tocar en un uno: el golpe fuerte con el que arranca el compás. Después seguí, un toque por golpe."
      onClose={onClose}
    >
      {(close) => (
        <div className="space-y-3">
          <button
            type="button"
            // Al apoyar el dedo, y no al levantarlo: el tiempo es lo que se mide.
            onPointerDown={(event) => event.button === 0 && on && tap()}
            onClick={(event) => (event.detail === 0 || !on) && tap()}
            className="key grid h-56 flat:h-36 w-full touch-none place-content-center gap-2 rounded-3xl text-center select-none active:brightness-150"
          >
            <span className="font-mono text-6xl leading-none font-semibold tracking-tighter">
              {tempo ? (Math.round(pulse(tempo) * 10) / 10).toLocaleString("es") : "—"}
            </span>
            <span className="text-lg text-soft">{status}</span>
          </button>
          {problem && <p className="text-soft">{problem}</p>}
          <p className="text-sm text-soft">Cuantos más golpes marques, más exacto queda.</p>
          <div className="grid grid-cols-2 gap-2">
            <Button
              icon={RotateCcw}
              className={SMALL}
              disabled={taps.length === 0}
              onClick={() => setTaps([])}
            >
              De nuevo
            </Button>
            <Button
              main
              className={SMALL}
              disabled={!tempo}
              onClick={() => {
                onDone(taps);
                close();
              }}
            >
              Usar este
            </Button>
          </div>
        </div>
      )}
    </Sheet>
  );
}
