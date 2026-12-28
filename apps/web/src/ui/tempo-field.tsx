import { Minus, Plus } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { marked, steady } from "../song/grid";

/** Más separados que esto, en milisegundos, no son dos golpes seguidos: se empezó de nuevo. */
const LOST = 2200;

interface TempoFieldProps {
  value: number;
  /** El más lento y el más rápido que se pueden elegir. */
  within?: readonly [number, number];
  onChange: (tempo: number) => void;
}

/** Un tempo: se escribe, se ajusta de a uno o se marca con el dedo. */
export function TempoField({ value, within = [0, 999], onChange }: TempoFieldProps) {
  const [slowest, fastest] = within;
  const near = (tempo: number) => Math.min(fastest, Math.max(slowest, steady(tempo)));
  const [text, setText] = useState(`${value}`);
  const taps = useRef<number[]>([]);
  // Si cambió desde otro lado, y no es que todavía se lo está escribiendo.
  // biome-ignore lint/correctness/useExhaustiveDependencies: los límites no cambian con el campo a la vista.
  useEffect(() => setText((now) => (near(Number(now)) === value ? now : `${value}`)), [value]);
  const tap = () => {
    const now = performance.now();
    if (now - (taps.current.at(-1) ?? now) > LOST) taps.current = [];
    taps.current.push(now);
    const pulse = marked(taps.current.map((time) => time / 1000));
    if (pulse) onChange(near(pulse));
  };
  const step = "key grid min-h-14 place-items-center rounded-xl disabled:opacity-40";
  return (
    <div className="grid grid-cols-[3.5rem_1fr_3.5rem_1.5fr] gap-2">
      <button
        type="button"
        aria-label="Más lento"
        disabled={value <= slowest}
        onClick={() => onChange(near(value - 1))}
        className={step}
      >
        <Minus aria-hidden className="size-5" />
      </button>
      <input
        inputMode="numeric"
        aria-label="Golpes por minuto"
        value={text}
        maxLength={3}
        autoComplete="off"
        enterKeyHint="done"
        onChange={(event) => {
          const digits = event.target.value.replace(/\D/g, "");
          setText(digits);
          if (digits && near(Number(digits)) === Number(digits)) onChange(Number(digits));
        }}
        onFocus={(event) => event.target.select()}
        onBlur={() => setText(`${value}`)}
        className="min-w-0 rounded-xl bg-deep text-center font-mono text-2xl font-semibold tracking-tighter inset-ring inset-ring-line select-text"
      />
      <button
        type="button"
        aria-label="Más rápido"
        disabled={value >= fastest}
        onClick={() => onChange(near(value + 1))}
        className={step}
      >
        <Plus aria-hidden className="size-5" />
      </button>
      <button
        type="button"
        // Al apoyar el dedo, y no al levantarlo: el tiempo es lo que se mide.
        onPointerDown={(event) => event.button === 0 && tap()}
        onClick={(event) => event.detail === 0 && tap()}
        className="key min-h-14 touch-none rounded-xl font-semibold tracking-tight active:brightness-150"
      >
        Marcarlo
      </button>
    </div>
  );
}
