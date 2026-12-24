import { Infinity as Picture } from "lucide-react";
import { tonic } from "../audio/pad";
import type { Song } from "../song/demo";
import { ENDLESS, type Endless, padded } from "../song/endless";
import { TouchButton } from "../ui/touch-button";

interface EndlessTilesProps {
  song: Song;
  /** Sin esto están apagadas: no entran más partes. */
  onPick?: ((what: Endless) => void) | undefined;
}

/** Lo que se puede sumar al orden sin que esté en la grabación. */
export function EndlessTiles({ song, onPick }: EndlessTilesProps) {
  // Sin saber el tono, el pad podría chocar con la canción.
  const lost = tonic(song.key) === null;
  return (
    <fieldset className="mt-4 min-w-0">
      <legend className="mb-2 text-sm leading-tight text-pretty text-soft desk:text-base">
        {lost
          ? "Sin final, hasta que toques «Siguiente ya». Para el pad falta el tono de la canción."
          : "Sin final, hasta que toques «Siguiente ya»:"}
      </legend>
      <div
        data-tone="endless"
        className="grid grid-cols-[1fr_1fr_1.35fr] gap-2 desk:grid-cols-3 desk:gap-2.5"
      >
        {ENDLESS.map(({ what, name }) => (
          <TouchButton
            key={what}
            means={name}
            disabled={!onPick || (lost && padded({ endless: what }))}
            onTap={() => onPick?.(what)}
            className="clip flex min-h-12 items-center justify-center gap-1.5 rounded-[0.6875rem] px-1.5 py-1.5 text-sm leading-tight font-semibold tracking-tight disabled:opacity-40 desk:min-h-14 desk:text-base"
          >
            <Picture aria-hidden className="size-4.5 shrink-0 stroke-2 text-bright desk:size-6" />
            {name}
          </TouchButton>
        ))}
      </div>
    </fieldset>
  );
}
