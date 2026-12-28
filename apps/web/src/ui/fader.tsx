import { type KeyboardEvent, type PointerEvent, useRef } from "react";

/** Alto de la perilla, en píxeles. */
const KNOB = 30;
/** Lo que se mueve la perilla: nunca menos que nada, por más bajo que sea el lugar. */
const TRAVEL = `max(0px, 100% - ${KNOB}px)`;
/** Lo mínimo que recorre el dedo de punta a punta. Con menos, un milímetro ya sería mucho volumen. */
const LEAST = 120;
/** Cerca de lo grabado se queda ahí: encontrar justo ese punto con el dedo es imposible. */
const MAGNET = 0.025;
const DOUBLE_TAP = 320;

const KEYS: Record<string, number> = {
  ArrowUp: 0.02,
  ArrowRight: 0.02,
  ArrowDown: -0.02,
  ArrowLeft: -0.02,
  PageUp: 0.1,
  PageDown: -0.1,
  Home: Number.NEGATIVE_INFINITY,
  End: Number.POSITIVE_INFINITY,
};

interface FaderProps {
  label: string;
  /** En 1 suena como se grabó. */
  value: number;
  max: number;
  /** A dónde vuelve con dos toques. */
  home: number;
  onChange: (value: number) => void;
}

/**
 * Una perilla de consola. Se mueve lo que se mueve el dedo, sin saltar a donde se apoyó: rozarla no
 * cambia el volumen.
 */
export function Fader({ label, value, max, home, onChange }: FaderProps) {
  const box = useRef<HTMLDivElement>(null);
  const grip = useRef<{ y: number; from: number; moved: boolean } | null>(null);
  const tapped = useRef(0);
  const set = (next: number) => {
    const inside = Math.min(max, Math.max(0, next));
    onChange(Math.abs(inside - 1) < MAGNET ? 1 : inside);
  };

  const grab = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    grip.current = { y: event.clientY, from: value, moved: false };
  };
  const drag = (event: PointerEvent) => {
    const held = grip.current;
    if (!held || !box.current) return;
    const moved = held.y - event.clientY;
    if (!held.moved && Math.abs(moved) < 3) return;
    held.moved = true;
    set(held.from + (moved / Math.max(LEAST, box.current.clientHeight - KNOB)) * max);
  };
  const drop = (event: PointerEvent) => {
    const held = grip.current;
    grip.current = null;
    if (!held || held.moved) return;
    if (event.timeStamp - tapped.current < DOUBLE_TAP) onChange(home);
    tapped.current = event.timeStamp;
  };
  /** El dedo iba de costado, para ver los otros canales: queda como estaba. */
  const forget = () => {
    if (grip.current?.moved) onChange(grip.current.from);
    grip.current = null;
  };
  const press = (event: KeyboardEvent) => {
    const by = KEYS[event.key];
    if (by === undefined) return;
    event.preventDefault();
    const next = Math.min(max, Math.max(0, value + by));
    onChange(Math.round(next * 100) / 100);
  };

  const share = value / max;
  return (
    <div
      ref={box}
      role="slider"
      tabIndex={0}
      aria-label={label}
      aria-orientation="vertical"
      aria-valuemin={0}
      aria-valuemax={Math.round(max * 100)}
      aria-valuenow={Math.round(value * 100)}
      onPointerDown={grab}
      onPointerMove={drag}
      onPointerUp={drop}
      onPointerCancel={forget}
      onKeyDown={press}
      className="relative min-h-0 w-full flex-1 cursor-grab touch-pan-x active:cursor-grabbing"
    >
      <span className="absolute inset-y-[15px] left-1/2 w-1 -translate-x-1/2 overflow-hidden rounded-full bg-black shadow-[0_0_0_1px_rgb(255_255_255/0.08)]">
        <span
          className="absolute inset-0 origin-bottom bg-soft/70"
          style={{ transform: `scaleY(${share})` }}
        />
      </span>
      {/* La marca de lo grabado. */}
      <span
        className="absolute left-1/2 h-px w-7 max-w-full -translate-x-1/2 bg-white/35"
        style={{ bottom: `calc(${KNOB / 2}px + ${TRAVEL} * ${1 / max})` }}
      />
      <span
        className="absolute left-1/2 grid w-9 max-w-[calc(100%-1rem)] -translate-x-1/2 place-items-center rounded-lg beside:max-w-[calc(100%-0.75rem)] bg-linear-to-b from-[#e9ecf0] to-[#aab2bc] shadow-[0_3px_8px_rgb(0_0_0/0.6),inset_0_1px_0_white]"
        style={{ height: KNOB, bottom: `calc(${TRAVEL} * ${share})` }}
      >
        <span className="h-0.5 w-3/5 rounded-full bg-dark/75" />
      </span>
    </div>
  );
}
