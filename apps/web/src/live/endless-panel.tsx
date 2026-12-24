import { Infinity as Endless } from "lucide-react";
import { tonic } from "../audio/pad";
import type { Notation } from "../song/chords";
import type { Section, Song } from "../song/demo";
import { padded, SOUNDING, type Endless as What } from "../song/endless";
import type { View } from "./look";
import { Preview } from "./next-up";

const ALONE = "flex-1 flex-col justify-center text-center";
/** Con otra después, en un celu parado va en un renglón: el lugar es para la letra que viene. */
const BESIDE =
  "shrink-0 py-3 tight:py-2 half:flex-1 half:justify-center flat:w-[38%] flat:flex-col flat:justify-center flat:text-center tall:flex-1 tall:flex-col tall:justify-center tall:text-center desk:flex-1 desk:flex-col desk:justify-center desk:text-center";

interface EndlessPanelProps {
  song: Song;
  view: View;
  notation: Notation;
}

/**
 * Lo que se ve en una parte sin final: qué suena y cómo se sigue. En un celu va también la letra de la que
 * viene, para prepararse; en una pantalla más grande ya está al lado.
 */
export function EndlessPanel({ song, view, notation }: EndlessPanelProps) {
  const section = song.sections[view.section] as Section;
  const next = view.next === null ? undefined : song.sections[view.next];
  const silent = padded(section) && tonic(song.key) === null && view.pad === null;
  return (
    <div className="flex min-h-0 flex-1 flex-col flat:flex-row">
      <div
        className={`flex min-h-0 items-center gap-x-4 gap-y-1.5 overflow-hidden px-4 desk:gap-y-3 ${next ? BESIDE : ALONE}`}
      >
        <Endless
          aria-hidden
          className={`shrink-0 stroke-[1.75] text-bright flat:size-11 half:hidden tall:size-28 desk:size-28 ${next ? "size-10" : "size-16"}`}
        />
        <div>
          <p className="text-lg leading-tight font-semibold tall:text-3xl desk:text-3xl">
            {SOUNDING[section.endless as What]}
          </p>
          <p className="mt-0.5 leading-snug text-pretty text-soft flat:text-balance tall:mt-2 tall:text-xl desk:mt-2 desk:text-xl">
            {silent
              ? "Falta el tono de la canción: prendé el pad a mano, en «Pads»."
              : next
                ? "Hasta que toques «Siguiente ya»."
                : "Hasta que toques «Terminar»."}
          </p>
        </div>
      </div>
      {next && (
        <div className="flex min-h-0 flex-1 flex-col border-t border-line flat:border-t-0 flat:border-l half:hidden tall:hidden desk:hidden">
          <Preview section={next} heading="Después" notation={notation} fill />
        </div>
      )}
    </div>
  );
}
