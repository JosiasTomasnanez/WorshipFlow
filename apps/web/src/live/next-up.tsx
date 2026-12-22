import { X } from "lucide-react";
import { type Notation, plain, spell } from "../song/chords";
import type { Section, Song } from "../song/demo";
import { press } from "../ui/press";
import { Chart } from "./chart";
import type { View } from "./look";
import type { Stage } from "./stage";

interface NextUpProps {
  song: Song;
  view: View;
  stage: Stage | null;
  notation: Notation;
}

/**
 * Lo que viene, con su color, para prepararse antes de llegar. En una pantalla grande entra también
 * su letra.
 */
export function NextUp({ song, view, stage, notation }: NextUpProps) {
  const { mode, next, queued, repeating } = view;
  const section = mode === "padOnly" || next === null ? undefined : song.sections[next];
  const title = section
    ? `${repeating ? "Al dejar de repetir," : "Sigue"} ${section.name}`
    : mode === "padOnly"
      ? "Tocá una parte y vuelven a entrar"
      : "Después de esto termina";

  return (
    <aside
      data-tone={section?.kind ?? "ending"}
      className="grid min-h-0 [grid-area:next] desk:grid-rows-[auto_1fr] desk:gap-3 desk:overflow-hidden desk:rounded-2xl desk:bg-ground desk:p-3"
    >
      {section && queued ? (
        <Queued section={section} queued={queued} stage={stage} notation={notation} />
      ) : (
        <p className="flex min-h-14 flex-col justify-center rounded-xl bg-raised px-4 py-2 flat:min-h-10 flat:py-1 tight:min-h-10 tight:py-1">
          <span className="truncate text-lg leading-tight font-bold text-bright">{title}</span>
          {section && (
            <span className="truncate text-sm text-soft flat:hidden tight:hidden desk:hidden">
              {preview(section, notation)}
            </span>
          )}
        </p>
      )}
      {section && (
        <div className="hidden min-h-0 text-soft desk:grid">
          <Chart section={section} notation={notation} largest={34} />
        </div>
      )}
    </aside>
  );
}

const preview = (section: Section, notation: Notation) =>
  section.lines[0]
    ? plain(section.lines[0])
    : section.chords
        .flatMap((bar) => bar.split(" "))
        .map((chord) => spell(chord, notation))
        .join("  ");

interface QueuedProps {
  section: Section;
  queued: NonNullable<View["queued"]>;
  stage: Stage | null;
  notation: Notation;
}

/** El salto que se pidió: cuándo llega, cómo adelantarlo y cómo arrepentirse. */
function Queued({ section, queued, stage, notation }: QueuedProps) {
  const { soon, beats } = queued;
  return (
    <div className="flex gap-2">
      <button
        type="button"
        {...press(() => stage?.goTo(queued.section))}
        className="min-h-14 min-w-0 flex-1 rounded-xl bg-bright px-4 py-1.5 text-left text-ground flat:min-h-10 tight:min-h-10"
      >
        <span className="block truncate text-lg leading-tight font-bold">
          {soon
            ? `Salta a ${section.name}${beats === null ? "" : ` en ${beats}`}`
            : `Al terminar, salta a ${section.name}`}
        </span>
        <span className="block truncate text-sm font-medium flat:hidden tight:hidden">
          {soon ? preview(section, notation) : "Tocá de nuevo para saltar ya"}
        </span>
      </button>
      <button
        type="button"
        aria-label="Cancelar el salto"
        {...press(() => stage?.cancelJump())}
        className="grid w-14 shrink-0 place-items-center rounded-xl bg-raised"
      >
        <X aria-hidden className="size-6" />
      </button>
    </div>
  );
}
