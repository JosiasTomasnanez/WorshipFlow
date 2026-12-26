import { type ReactNode, useMemo } from "react";
import type { Played } from "./glance";
import { type Ring, ring } from "./ring";

interface DiscProps extends Ring {
  songs: readonly (readonly Played[])[];
  /** El grosor de cada rayita. */
  thick: number;
  /** De qué es: al abrirla, el disco pasa a la otra pantalla (`ui/passage.ts`). */
  record?: string;
  /** Gira apenas, sin parar. Uno solo por pantalla. */
  turning?: boolean;
  className?: string;
  /** Lo que va en el medio. */
  children?: ReactNode;
}

/** Los surcos, entre el centro y las rayitas. Uno vacío los tiene en todos lados. */
const grooves = (inner: number, empty: boolean) =>
  Array.from({ length: empty ? 18 : 5 }, (_, index) =>
    empty ? 96 - index * 3.5 : inner - 2 - index * 3,
  );

/** La tapa de una canción: un disco dibujado con su sonido, y cada parte en su color. */
export function Disc({
  songs,
  lines,
  inner,
  thick,
  record,
  turning = false,
  className = "",
  children,
}: DiscProps) {
  const arcs = useMemo(() => ring(songs, { lines, inner }), [songs, lines, inner]);
  return (
    <span data-record={record} className={`disc ${className}`}>
      <svg
        aria-hidden
        viewBox="-100 -100 200 200"
        fill="none"
        strokeLinecap="round"
        strokeWidth={thick}
        data-turning={turning || undefined}
        className="disc-lines absolute inset-0 size-full"
      >
        {grooves(inner, arcs.length === 0).map((radius) => (
          <circle key={radius} r={radius} strokeWidth={0.5} className="stroke-white/5" />
        ))}
        {arcs.map(({ kind, path }, index) => (
          <path
            // biome-ignore lint/suspicious/noArrayIndexKey: la misma parte puede ir varias veces.
            key={index}
            data-tone={kind}
            d={path}
            className="stroke-bright"
          />
        ))}
      </svg>
      <span className="absolute inset-0 grid place-items-center">{children}</span>
    </span>
  );
}
