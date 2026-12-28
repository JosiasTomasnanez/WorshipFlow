import { Infinity as Endless } from "lucide-react";
import type { Notation } from "../song/chords";
import type { Section, Song } from "../song/demo";
import { padded, SOUNDING, type Endless as What } from "../song/endless";
import { tonic } from "../song/key";
import type { Coming } from "./lineup";
import type { View } from "./look";
import { ComingPreview, Preview } from "./next-up";

const ALONE = "flex-1 flex-col justify-center text-center";
/** Con otra después, en un celu parado va en un renglón: el lugar es para la letra que viene. */
const BESIDE =
  "shrink-0 py-3 tight:py-2 half:flex-1 half:justify-center flat:w-[38%] flat:flex-col flat:justify-center flat:text-center tall:flex-1 tall:flex-col tall:justify-center tall:text-center desk:flex-1 desk:flex-col desk:justify-center desk:text-center";

interface EndlessPanelProps {
  song: Song;
  view: View;
  /** La que viene en el repertorio, si se está tocando uno. */
  coming: Coming | null;
  /** Lo que había que acordarse, si es un momento sin canción. */
  note?: string | undefined;
  notation: Notation;
  /** Se maneja desde otro equipo. */
  watching?: boolean;
}

/**
 * Lo que se ve en una parte sin final: qué suena y cómo se sigue. En un celu va también la letra de la que
 * viene, para prepararse; en una pantalla más grande ya está al lado.
 */
export function EndlessPanel(props: EndlessPanelProps) {
  const { song, view, coming, note, notation, watching = false } = props;
  const section = song.sections[view.section] as Section;
  const next = view.next === null ? undefined : song.sections[view.next];
  const more = next !== undefined || coming !== null;
  const silent = padded(section) && tonic(song.key) === null && view.pad === null;
  return (
    <div className="flex min-h-0 flex-1 flex-col flat:flex-row">
      <div
        className={`flex min-h-0 items-center gap-x-4 gap-y-1.5 overflow-hidden px-4 desk:gap-y-3 ${more ? BESIDE : ALONE}`}
      >
        <Endless
          aria-hidden
          className={`shrink-0 stroke-[1.75] text-bright half:hidden tall:size-28 desk:size-28 ${note ? "flat:hidden" : "flat:size-11"} ${more ? "size-10" : "size-16"}`}
        />
        <div>
          <p className="text-lg leading-tight font-semibold tall:text-3xl desk:text-3xl">
            {SOUNDING[section.endless as What]}
          </p>
          <p className="mt-0.5 leading-snug text-pretty text-soft flat:text-balance tall:mt-2 tall:text-xl desk:mt-2 desk:text-xl">
            {silent && !watching
              ? "Falta el tono de la canción: prendé el pad a mano, en «Pads»."
              : more
                ? `Hasta que ${watching ? "toquen" : "toques"} «Siguiente ya».`
                : `Hasta que ${watching ? "toquen" : "toques"} «Terminar».`}
          </p>
          {note && (
            <p className="mt-1 line-clamp-3 leading-snug text-pretty wrap-anywhere tall:mt-4 tall:text-2xl desk:mt-4 desk:text-2xl">
              {note}
            </p>
          )}
        </div>
      </div>
      {more && (
        <div className="flex min-h-0 flex-1 flex-col border-t border-line flat:border-t-0 flat:border-l half:hidden tall:hidden desk:hidden">
          {next && <Preview section={next} heading="Después" notation={notation} fill />}
          {!next && coming && <ComingPreview coming={coming} notation={notation} />}
        </div>
      )}
    </div>
  );
}
