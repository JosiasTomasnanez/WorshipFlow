import type { Strength } from "../song/score";

/** Con cuánta fuerza se toca una parte, de menos a más. */
export const FORCES: Record<Strength, string> = {
  1: "Muy suave",
  2: "Suave",
  3: "Fuerte",
  4: "Con todo",
};
export const STRENGTHS = [1, 2, 3, 4] as const satisfies readonly Strength[];

/** Cuatro rayitas que van creciendo: cuantas más prendidas, más fuerte. */
export const Force = ({ value, className = "" }: { value: Strength; className?: string }) => (
  <span aria-hidden className={`flex h-4 items-end gap-[3px] ${className}`}>
    {STRENGTHS.map((one) => (
      <span
        key={one}
        className={`w-1 rounded-full bg-current ${one <= value ? "" : "opacity-25"}`}
        style={{ height: `${one * 25}%` }}
      />
    ))}
  </span>
);
