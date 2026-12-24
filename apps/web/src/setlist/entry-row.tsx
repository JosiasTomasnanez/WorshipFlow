import { ChevronRight, GripVertical } from "lucide-react";
import { calledIn } from "../song/arrangements";
import { type Notation, spell } from "../song/chords";
import { momentText } from "../song/moment";
import { type Entry, PASSES, type Planned } from "../song/setlist";
import { useMaking } from "../song/workshop";
import { makingText } from "../ui/making";
import { minutes } from "../ui/time";
import type { useReorder } from "../ui/use-reorder";
import type { AboutEntry } from "./about";
import { PASS_ICONS } from "./pass-sheet";

/** Las partes de la canción en una rayita, cada una con su color: así se la reconoce sin leer. */
function Ribbon({ parts }: Pick<AboutEntry, "parts">) {
  return (
    <span aria-hidden className="flex h-1 gap-0.5 overflow-hidden rounded-full">
      {parts.map(({ kind, bars }, index) => (
        <span
          // biome-ignore lint/suspicious/noArrayIndexKey: la misma parte puede ir varias veces.
          key={index}
          data-tone={kind}
          className="min-w-0 basis-0 bg-bright/60"
          style={{ flexGrow: bars }}
        />
      ))}
    </span>
  );
}

interface FactsProps {
  entry: Entry;
  /** `undefined` si es una canción que no está en este equipo. */
  about: AboutEntry | undefined;
  notation: Notation;
  /** De qué repertorio es. */
  setlist: string;
}

/** El tono, el tempo, lo que dura y en qué orden va; o qué suena, si es un momento. */
function Facts({ entry, about, notation, setlist }: FactsProps) {
  if ("moment" in entry) return momentText(entry.moment, notation);
  if (!about) return <span className="text-bright">No está en este equipo</span>;
  const { key, tempo, seconds, form } = about;
  return (
    <>
      <span className="mr-2.5 font-mono text-[0.8125rem]">
        {key && <b className="mr-2 font-semibold text-ink">{spell(key, notation)}</b>}
        {`${tempo} · ${minutes(seconds)}`}
      </span>
      {form.id && <span className="mr-2.5 text-ink">{calledIn(form, setlist)}</span>}
      <Preparing song={entry.song} manner={about.manner} />
    </>
  );
}

/** Si va en otro tono o a otro tempo, cómo va eso. */
const Preparing = ({ song, manner }: Pick<Planned, "song"> & Pick<AboutEntry, "manner">) =>
  makingText(useMaking(song, manner));

interface EntryRowProps extends FactsProps {
  index: number;
  last: boolean;
  reorder: ReturnType<typeof useReorder>;
  onOpen: () => void;
  onPass: () => void;
}

/** Un renglón del repertorio y, abajo, cómo se pasa al que sigue. */
export function EntryRow(props: EntryRowProps) {
  const { entry, about, notation, setlist, index, last, reorder, onOpen, onPass } = props;
  const title = about?.title ?? entry.title;
  const moment = "moment" in entry;
  const Icon = PASS_ICONS[entry.pass];
  return (
    <li {...reorder.row(index)} className="group relative data-held:z-10">
      <div
        data-tone={moment ? "endless" : about ? undefined : "careful"}
        className="flex rounded-2xl bg-deep inset-ring inset-ring-line transition-colors group-data-held:bg-raised group-data-held:shadow-2xl group-data-held:shadow-black"
      >
        <button
          type="button"
          {...reorder.handle(index)}
          aria-label={`Mover ${title}`}
          title="Arrastralo, o usá las flechas del teclado"
          className="grid w-12 shrink-0 cursor-grab touch-none place-items-center rounded-l-2xl text-soft group-data-held:cursor-grabbing group-data-held:text-ink"
        >
          <GripVertical aria-hidden className="size-5.5" />
        </button>
        <button
          type="button"
          aria-haspopup="dialog"
          onClick={onOpen}
          className="flex min-w-0 flex-1 items-center gap-3 rounded-r-2xl py-3 pr-3 text-left outline-offset-[-3px] transition hover:bg-white/4 active:bg-white/8"
        >
          <span className="min-w-0 flex-1 space-y-1.5">
            <span className="flex items-baseline gap-2.5">
              <span className="shrink-0 font-mono text-[0.8125rem] text-soft">{index + 1}</span>
              <span
                className={`text-lg leading-tight font-semibold tracking-tight wrap-anywhere ${moment ? "text-pale" : ""}`}
              >
                {title}
              </span>
            </span>
            <span className="block text-[0.875rem] leading-snug text-soft">
              <Facts entry={entry} about={about} notation={notation} setlist={setlist} />
            </span>
            {entry.note && (
              <span className="block text-[0.9375rem] leading-snug wrap-anywhere">
                {entry.note}
              </span>
            )}
            {about && <Ribbon parts={about.parts} />}
          </span>
          <ChevronRight aria-hidden className="size-5 shrink-0 text-soft" />
        </button>
      </div>
      {/* El último guarda el mismo lugar: así, al arrastrar, los demás se corren justo lo que ocupan. */}
      <div className={`h-11 pl-12 transition-opacity ${reorder.dragging ? "opacity-0" : ""}`}>
        {!last &&
          (moment ? (
            <p className="flex h-full items-center text-sm text-soft">Sigue cuando la tocan</p>
          ) : (
            <button
              type="button"
              aria-haspopup="dialog"
              onClick={onPass}
              className="flex h-full w-full items-center gap-2 rounded-lg text-left text-sm text-soft transition hover:text-ink"
            >
              <Icon aria-hidden className="size-4 shrink-0" />
              {PASSES.find(({ value }) => value === entry.pass)?.name}
              <span className="sr-only">{` al terminar ${title}`}</span>
            </button>
          ))}
      </div>
    </li>
  );
}
