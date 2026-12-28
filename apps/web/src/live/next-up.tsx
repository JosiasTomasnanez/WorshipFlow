import { type Notation, spell } from "../song/chords";
import type { Section, Song } from "../song/demo";
import { SOUNDING } from "../song/endless";
import { toneOf } from "../song/tone";
import { beats } from "../ui/time";
import { Lyrics } from "./chart";
import { HintStrip } from "./hint";
import { arrival, type Coming, facts } from "./lineup";
import type { View } from "./look";

interface NextUpProps {
  song: Song;
  view: View;
  /** La que viene en el repertorio, si se está tocando uno. */
  coming: Coming | null;
  notation: Notation;
}

function heading({ mode, queued, section, repeating }: View): string {
  if (queued?.section === section) return "Una vez más";
  if (!queued && (mode === "padOnly" || mode === "waiting" || mode === "paused")) {
    return repeating ? "Al dejar de repetir" : "Después sigue";
  }
  if (queued?.soon) return queued.beats === null ? "Salta a" : `En ${beats(queued.beats)} salta a`;
  if (queued) return "Al terminar salta a";
  return repeating ? "Al dejar de repetir" : "Sigue";
}

/** Lo que viene, con su color y su letra, para prepararse antes de llegar. Solo donde entra. */
export function NextUp({ song, view, coming, notation }: NextUpProps) {
  const section = view.next === null ? null : (song.sections[view.next] as Section);
  // Una parte sin letra ocupa poco: alcanza el lugar para adelantar también la siguiente.
  const short = section?.lines.length === 0;
  const after = short ? song.sections[(view.next as number) + 1] : undefined;
  return (
    <aside className="hidden min-h-0 flex-col overflow-hidden rounded-[1.125rem] bg-deep inset-ring inset-ring-line [grid-area:next] tall:flex desk:flex">
      {section ? (
        <Preview section={section} heading={heading(view)} notation={notation} fill={!after} />
      ) : coming ? (
        <ComingPreview coming={coming} notation={notation} />
      ) : (
        <Heading name="termina" tone="ending">
          Después de esto
        </Heading>
      )}
      {after ? (
        <Preview section={after} heading="Y después" notation={notation} fill />
      ) : (
        short && coming && <ComingPreview coming={coming} notation={notation} brief />
      )}
    </aside>
  );
}

interface PreviewProps {
  section: Section;
  heading: string;
  notation: Notation;
  /** Ocupa todo el lugar que queda. */
  fill: boolean;
}

export function Preview({ section, heading, notation, fill }: PreviewProps) {
  return (
    <div
      data-tone={toneOf(section)}
      className={`flex min-h-0 flex-col not-first:border-t not-first:border-line ${fill ? "flex-1" : ""}`}
    >
      <Heading name={section.name} tone={toneOf(section)}>
        {heading}
      </Heading>
      <HintStrip hint={section.hint} />
      <Content section={section} notation={notation} />
    </div>
  );
}

/** Lo que hay que cantar o tocar en una parte, en chico. */
function Content({ section, notation }: Pick<PreviewProps, "section" | "notation">) {
  return (
    <div className="flex min-h-0 flex-1 flex-col px-4 pt-1 pb-2 tall:px-6 desk:px-6 desk:pb-4">
      {section.endless ? (
        <p className="pt-3 leading-snug text-pretty text-soft desk:text-lg">
          {`${SOUNDING[section.endless]}, sin final.`}
        </p>
      ) : section.lines.length > 0 ? (
        <Lyrics section={section} notation={notation} largest={26} />
      ) : (
        <p className="flex flex-wrap gap-x-[1em] gap-y-1 pt-3 font-mono text-xl font-semibold text-ink/65 desk:text-2xl">
          {section.chords.map((names, bar) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: los compases no cambian de lugar.
            <span key={bar}>
              {names
                .split(" ")
                .map((name) => spell(name, notation))
                .join(" ")}
            </span>
          ))}
        </p>
      )}
    </div>
  );
}

interface ComingPreviewProps {
  coming: Coming;
  notation: Notation;
  /** Sin lugar para mostrar cómo empieza. */
  brief?: boolean;
}

/** La que sigue en el repertorio: en qué tono está, qué había que acordarse y cómo empieza. */
export function ComingPreview({ coming, notation, brief = false }: ComingPreviewProps) {
  const { title, note, song, moment, failed } = coming;
  const first = song.sections[0] as Section;
  return (
    <div
      data-tone={toneOf(first)}
      className={`flex min-h-0 flex-col not-first:border-t not-first:border-line ${brief ? "shrink-0" : "flex-1"}`}
    >
      <Heading name={title} tone={failed ? "careful" : toneOf(first)}>
        {arrival(coming)}
      </Heading>
      <div className="space-y-1.5 px-4 pt-2.5 pb-1.5 leading-snug tall:px-6 desk:px-6 desk:pt-4 desk:text-lg">
        <p className="font-mono text-[0.9375rem] text-soft desk:text-base">
          {facts(coming, notation)}
        </p>
        {failed && <p className="text-soft">Cuando le toque se prueba otra vez.</p>}
        {note && <p className="line-clamp-3 text-pretty wrap-anywhere">{note}</p>}
      </div>
      {!brief && !moment && !failed && (
        <>
          <p className="px-4 pt-2 font-semibold text-bright tall:px-6 desk:px-6 desk:pt-3 desk:text-lg">
            {first.name}
          </p>
          <Content section={first} notation={notation} />
        </>
      )}
    </div>
  );
}

const Heading = ({ name, tone, children }: { name: string; tone: string; children: string }) => (
  <h3
    data-tone={tone}
    className="flex flex-wrap items-baseline gap-x-2.5 border-b border-line px-4 py-1.5 leading-tight font-medium text-soft tall:px-6 tall:py-2.5 desk:px-6 desk:py-4 desk:text-lg"
  >
    {children}
    <span className="text-xl leading-tight font-bold tracking-[-0.03em] text-bright tall:text-2xl desk:text-[1.75rem]">
      {name}
    </span>
  </h3>
);
