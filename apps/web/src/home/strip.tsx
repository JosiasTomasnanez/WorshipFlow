import type { Played } from "./glance";

/** Rayitas en toda la canción. Son fijas para no medir nada: puede haber cien canciones en la lista. */
const LINES = 84;

/** La canción de punta a punta, con cada parte en su color. */
export function Strip({ parts, className }: { parts: readonly Played[]; className: string }) {
  const total = parts.reduce((sum, { bars }) => sum + bars, 0);
  return (
    <span aria-hidden className={`flex gap-0.5 ${className}`}>
      {parts.map(({ kind, bars, wave }, index) => {
        const lines = Math.max(1, Math.round((LINES * bars) / total));
        return (
          <span
            // biome-ignore lint/suspicious/noArrayIndexKey: la misma parte puede ir varias veces.
            key={index}
            data-tone={kind}
            className="clip min-w-0 basis-0 rounded-[0.3rem] py-1"
            style={{ flexGrow: bars }}
          >
            <svg
              aria-hidden
              viewBox={`0 0 ${lines} 100`}
              preserveAspectRatio="none"
              className="block size-full overflow-visible text-bright"
            >
              <path
                d={sketch(wave, lines)}
                stroke="currentColor"
                strokeWidth={2}
                strokeLinecap="round"
                vectorEffect="non-scaling-stroke"
              />
            </svg>
          </span>
        );
      })}
    </span>
  );
}

/** Hasta lo más suave deja una marca. */
const LOWEST = 6;

/** Una rayita por pedazo, con lo más fuerte de cada uno. */
export function sketch(values: readonly number[], lines: number): string {
  return Array.from({ length: lines }, (_, line) => {
    const from = Math.floor((line * values.length) / lines);
    const to = Math.max(from + 1, Math.floor(((line + 1) * values.length) / lines));
    const half = Math.max(LOWEST, ...values.slice(from, to)) / 2;
    return `M${line + 0.5} ${50 - half}V${50 + half}`;
  }).join("");
}
