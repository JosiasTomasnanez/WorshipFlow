import { type PointerEvent, useRef } from "react";
import type { Tone } from "../song/tone";
import type { Bounds } from "../song/trim";
import { useProgress } from "../ui/use-progress";
import { Wave } from "../ui/wave";

/** Hasta qué tan lejos de una punta se la puede agarrar, en píxeles. Un dedo tapa bastante más que ella. */
const GRASP = 32;

/** Una parte de la canción, con su dibujo. */
export interface Piece {
  tone: Tone;
  bars: number;
  wave: readonly number[];
}

interface TrimmerProps {
  /** Todo lo que hay en los archivos, y las partes que lo cubren de punta a punta. */
  whole: Bounds;
  pieces: readonly Piece[];
  bounds: Bounds;
  /** Por dónde va lo que suena, de 0 a 1. Sin nada sonando no hay ninguna marca. */
  position: (() => number) | null;
  /** Mientras se arrastra una punta. Sin nada, se la soltó. */
  onDrag: (bounds: Bounds | null) => void;
  onTrim: (bounds: Bounds) => void;
}

/**
 * La canción entera con sus dos puntas, como al recortar un video. Se corren arrastrándolas; con el teclado
 * o un lector de pantalla, con los botones que van abajo.
 */
export function Trimmer({ whole, pieces, bounds, position, onDrag, onTrim }: TrimmerProps) {
  const box = useRef<HTMLDivElement>(null);
  /** La punta que se está arrastrando, y cómo estaba todo al agarrarla. */
  const held = useRef<{ edge: keyof Bounds; x: number; before: Bounds } | null>(null);
  const strip = useProgress<HTMLSpanElement>(() => position?.() ?? 0);
  const { from, to } = bounds;
  const total = whole.to - whole.from;
  const [left, right] = [(from - whole.from) / total, (whole.to - to) / total];

  const grab = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0 || held.current || !box.current) return;
    const { left: start, width } = box.current.getBoundingClientRect();
    const x = event.clientX - start;
    const [first, last] = [left * width, (1 - right) * width];
    // Si están pegadas, vale la del lado donde se tocó.
    const edge = x <= first || x - first < last - x ? "from" : "to";
    if (Math.abs(x - (edge === "from" ? first : last)) > GRASP) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    held.current = { edge, x: event.clientX, before: bounds };
  };
  const drag = (event: PointerEvent) => {
    if (!held.current || !box.current) return;
    const { edge, x, before } = held.current;
    // Se corre lo que se corre el dedo, sin saltar a donde se apoyó.
    const place =
      before[edge] + Math.round(((event.clientX - x) / box.current.clientWidth) * total);
    const next =
      edge === "from"
        ? { from: Math.max(whole.from, Math.min(before.to - 1, place)), to: before.to }
        : { from: before.from, to: Math.min(whole.to, Math.max(before.from + 1, place)) };
    if (next.from !== from || next.to !== to) onDrag(next);
  };
  const drop = () => {
    const before = held.current?.before;
    held.current = null;
    onDrag(null);
    if (before && (from !== before.from || to !== before.to)) onTrim(bounds);
  };
  const cancel = () => {
    held.current = null;
    onDrag(null);
  };

  const percent = (share: number) => `${share * 100}%`;
  return (
    <div
      onPointerDown={grab}
      onPointerMove={drag}
      onPointerUp={drop}
      onPointerCancel={cancel}
      className="cursor-ew-resize touch-pan-y rounded-xl bg-deep px-4 inset-ring inset-ring-line select-none"
    >
      <div ref={box} aria-hidden className="relative h-20">
        <Pieces pieces={pieces} className="opacity-35" />
        <span
          className="absolute inset-0"
          style={{ clipPath: `inset(0 ${percent(right)} 0 ${percent(left)})` }}
        >
          <Pieces pieces={pieces} />
        </span>
        <span
          ref={strip}
          className={`absolute inset-0 overflow-hidden ${position ? "" : "opacity-0"}`}
        >
          <span className="playhead block size-full border-l-2 border-white" />
        </span>
        <span
          className="absolute inset-y-1.5 border-y-2 border-ink"
          style={{ left: percent(left), right: percent(right) }}
        >
          <Handle className="right-full rounded-l-lg" />
          <Handle className="left-full rounded-r-lg" />
        </span>
      </div>
    </div>
  );
}

interface PiecesProps {
  pieces: readonly Piece[];
  className?: string;
}

/** Sin aire entre una y otra, para que cada compás caiga donde dicen las puntas. */
const Pieces = ({ pieces, className = "" }: PiecesProps) => (
  <span className={`absolute inset-x-0 inset-y-3.5 flex ${className}`}>
    {pieces.map(({ tone, bars, wave }, index) => (
      <span
        // biome-ignore lint/suspicious/noArrayIndexKey: dos partes pueden ser iguales.
        key={index}
        data-tone={tone}
        className="flex min-w-0 basis-0 px-px"
        style={{ flexGrow: bars }}
      >
        <Wave values={wave} bar={2} gap={1.5} className="flex-1 text-bright" />
      </span>
    ))}
  </span>
);

const Handle = ({ className }: { className: string }) => (
  <span className={`absolute -inset-y-0.5 grid w-3.5 place-items-center bg-ink ${className}`}>
    <span className="h-5 w-0.5 rounded-full bg-dark/70" />
  </span>
);
