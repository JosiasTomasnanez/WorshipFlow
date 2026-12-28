import type { Stem } from "../song/demo";
import { Meter } from "./meter";

interface StemMetersProps {
  stems: readonly Stem[];
  /** Nivel de una pista en este momento, de 0 a 1. */
  level: (stem: number) => number;
}

/** Las pistas moviéndose al ritmo de lo que suena. */
export function StemMeters({ stems, level }: StemMetersProps) {
  return (
    <ul className="grid grid-flow-row gap-x-8 gap-y-1.5 sm:grid-flow-col sm:grid-cols-none sm:grid-rows-8">
      {stems.map((stem, index) => (
        <li key={stem.id} className="grid grid-cols-[9.5rem_1fr] items-center gap-3 text-sm">
          <span className="truncate text-soft">{stem.name}</span>
          <Meter level={() => level(index)} className="h-2.5" />
        </li>
      ))}
    </ul>
  );
}
