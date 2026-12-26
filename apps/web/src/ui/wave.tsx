import { type Size, useSize } from "./use-size";

/** Hasta lo más suave deja una marca: un hueco parecería que ahí no hay nada. */
const LOWEST = 0.1;

interface WaveProps {
  /** Qué tan fuerte suena en cada momento, de 0 a 100. */
  values: readonly number[];
  /** Ancho de cada barrita y lugar entre una y otra, en píxeles. */
  bar?: number;
  gap?: number;
  /** Color de lo que ya sonó. Sin él, la onda es de un solo color. */
  played?: string;
  className?: string;
}

/** El dibujo del sonido. Lo que ya pasó lo marca `--done`, de `useProgress`. */
export function Wave({ values, bar = 2.4, gap = 1.9, played, className = "" }: WaveProps) {
  const [box, size] = useSize<HTMLSpanElement>(values);
  const path = draw(values, size, bar, gap);
  const line = <path d={path} stroke="currentColor" strokeWidth={bar} strokeLinecap="round" />;
  return (
    <span ref={box} aria-hidden className={`relative block ${className}`}>
      <svg aria-hidden className="absolute inset-0 size-full overflow-visible">
        {line}
      </svg>
      {played && (
        <svg aria-hidden className={`played absolute inset-0 size-full overflow-visible ${played}`}>
          {line}
        </svg>
      )}
    </span>
  );
}

/** Una rayita por pedazo, con lo más fuerte de cada uno. Entran las que dan el ancho y el dato. */
export function draw(
  values: readonly number[],
  { width, height }: Pick<Size, "width" | "height">,
  bar: number,
  gap: number,
): string {
  const count = Math.min(values.length, Math.floor((width + gap) / (bar + gap)));
  if (count < 1 || height <= bar) return "";
  const pitch = (width - bar) / Math.max(1, count - 1);
  return Array.from({ length: count }, (_, index) => {
    const from = Math.floor((index * values.length) / count);
    const to = Math.max(from + 1, Math.floor(((index + 1) * values.length) / count));
    const loudest = Math.max(...values.slice(from, to)) / 100;
    const half = (Math.max(LOWEST, loudest) * (height - bar)) / 2;
    const x = (bar / 2 + index * pitch).toFixed(1);
    return `M${x} ${(height / 2 - half).toFixed(1)}V${(height / 2 + half).toFixed(1)}`;
  }).join("");
}
