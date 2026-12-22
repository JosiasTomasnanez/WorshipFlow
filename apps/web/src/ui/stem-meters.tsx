import { useRef } from "react";
import type { Stem } from "../song/demo";
import { useFrame } from "./use-frame";

/** Lo más bajo que muestra el medidor, en decibeles. */
const FLOOR = -48;

const height = (level: number) =>
  level <= 0 ? 0 : Math.min(1, Math.max(0, 1 - (20 * Math.log10(level)) / FLOOR));

interface StemMetersProps {
  stems: readonly Stem[];
  /** Nivel de una pista en este momento, de 0 a 1. */
  level: (stem: number) => number;
}

/** Las pistas moviéndose al ritmo de lo que suena. */
export function StemMeters({ stems, level }: StemMetersProps) {
  const bars = useRef<(HTMLSpanElement | null)[]>([]);
  useFrame(() => {
    for (const [stem, bar] of bars.current.entries()) {
      if (bar) bar.style.transform = `scaleX(${height(level(stem))})`;
    }
  });

  return (
    <ul className="grid grid-flow-row gap-x-8 gap-y-1.5 sm:grid-flow-col sm:grid-rows-8">
      {stems.map((stem, index) => (
        <li key={stem.id} className="grid grid-cols-[9.5rem_1fr] items-center gap-3 text-sm">
          <span className="truncate text-soft">{stem.name}</span>
          <span aria-hidden className="h-2.5 overflow-hidden rounded-full bg-raised">
            <span
              ref={(bar) => {
                bars.current[index] = bar;
              }}
              className="block h-full origin-left rounded-full bg-bright"
              style={{ transform: "scaleX(0)" }}
            />
          </span>
        </li>
      ))}
    </ul>
  );
}
