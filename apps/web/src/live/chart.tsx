import { Megaphone } from "lucide-react";
import { useEffect } from "react";
import { type Notation, plain, type Syllable, spell, words } from "../song/chords";
import type { Section, Song } from "../song/demo";
import { toneOf } from "../song/tone";
import { glide } from "../ui/motion";
import { bars } from "../ui/time";
import { type FitOptions, useFit } from "../ui/use-fit";
import { useProgress } from "../ui/use-progress";
import { Wave } from "../ui/wave";
import { foreseeLyrics } from "./foresee";
import { arrival, type Coming, facts } from "./lineup";
import { progress, type View } from "./look";

interface ChartProps {
  section: Section;
  notation: Notation;
  /** Renglón y compás por los que va, si está sonando. */
  line?: number | undefined;
  bar?: number | undefined;
  /** Cuadro que se está oyendo. */
  position: () => number;
}

/** La letra con sus acordes, o los compases si la parte es instrumental. */
export function Chart(props: ChartProps) {
  const { section, notation, line } = props;
  return section.lines.length > 0 ? (
    <Lyrics section={section} notation={notation} line={line} largest={60} numbered />
  ) : (
    <Bars {...props} />
  );
}

/** Si no entra entero, se acompaña lo que va sonando. */
function useFollow(content: string, step: number, options: FitOptions) {
  const box = useFit<HTMLElement>(content, options);
  // No se usa `scrollIntoView` porque también movería la página que contiene a esta.
  // biome-ignore lint/correctness/useExhaustiveDependencies: otra parte empieza desde arriba.
  useEffect(() => {
    const element = box.current;
    const current = element?.querySelectorAll<HTMLElement>("[data-step]")[step];
    if (!element || !current) return;
    const top = current.offsetTop - (element.clientHeight - current.offsetHeight) / 2;
    element.scrollTo({ top, behavior: glide() });
  }, [box, step, content]);
  return box;
}

/**
 * Qué viene y con qué empieza, en un renglón. Es para un celu parado: en una pantalla más grande lo que
 * sigue va entero al lado, y en una más baja le sacaría lugar a la letra.
 */
export function Peek(props: PeekProps) {
  const { tone, when, name, first, hint } = ahead(props);
  return (
    <p
      data-tone={tone}
      className="flex h-9 shrink-0 items-center gap-[0.4em] border-t border-line px-4 text-[0.9375rem] leading-none whitespace-nowrap low:hidden tall:hidden desk:hidden"
    >
      <span className="sr-only">
        {`${when} ${name}${hint ? `. Indicación: ${hint}` : first && `: ${first}`}`}
      </span>
      <span aria-hidden className="shrink-0 text-soft">
        {when}
      </span>
      {/* Lo de al lado ocupa lo que sobra: el nombre se corta solo si ni así entra. */}
      <span aria-hidden data-name className="min-w-0 truncate pb-px font-semibold text-bright">
        {name}
      </span>
      {/* La indicación importa más que las primeras palabras: hay que saberla antes de llegar. */}
      {hint ? (
        <span
          aria-hidden
          className="flex min-w-0 flex-1 items-center gap-[0.35em] font-semibold text-bright"
        >
          <Megaphone className="size-[1.05em] shrink-0" />
          <span className="truncate pb-px">{hint}</span>
        </span>
      ) : (
        <span aria-hidden className="min-w-0 flex-1 truncate pb-px text-ink/75">
          {first}
        </span>
      )}
    </p>
  );
}

interface PeekProps {
  song: Song;
  view: View;
  /** La que viene en el repertorio, si se está tocando uno. */
  coming: Coming | null;
  notation: Notation;
}

/** Lo que se dice de la que viene. */
interface Peeked {
  tone: string;
  when: string;
  name: string;
  first: string;
  hint?: string | undefined;
}

function ahead({ song, view, coming, notation }: PeekProps): Peeked {
  const { next, queued, section, repeating } = view;
  const part = next === null ? undefined : song.sections[next];
  if (part) {
    const { name, lines, endless, hint } = part;
    const when = queued?.section === section ? "Otra vez" : repeating ? "Después" : "Sigue";
    const [line] = lines;
    const first = line ? plain(line.text) : endless ? "sin final" : bars(part.bars);
    return { tone: toneOf(part), when, name, first, hint };
  }
  if (!coming) return { tone: "ending", when: "Después", name: "termina", first: "" };
  const [first] = coming.song.sections;
  return {
    tone: coming.failed || !first ? "careful" : toneOf(first),
    when: arrival(coming),
    name: coming.title,
    first: facts(coming, notation),
  };
}

interface LyricsProps {
  section: Section;
  notation: Notation;
  line?: number | undefined;
  /** Tamaño máximo de la letra, en píxeles. */
  largest: number;
  /** Con el número de compás al costado. */
  numbered?: boolean;
}

export function Lyrics({ section, notation, line, largest, numbered }: LyricsProps) {
  const texts = section.lines.map(({ text }) => text).join("\n");
  const box = useFollow(`${section.start} ${notation} ${texts}`, line ?? 0, {
    largest,
    columns: 2,
    foresee: foreseeLyrics,
  });
  const half = Math.ceil(section.lines.length / 2);
  // Sin ningún acorde, el lugar que ocupaban es para una letra más grande.
  const bare = !section.lines.some(({ text }) => text.includes("["));
  return (
    <div
      ref={box as React.RefObject<HTMLDivElement | null>}
      className={`relative grid min-h-0 flex-1 overflow-y-auto overscroll-contain scrollbar-none data-[columns=2]:grid-cols-2 ${numbered ? "content-center-safe py-2 desk:py-3" : "content-start gap-x-8"}`}
    >
      {[0, half].map((from) => (
        <div key={from}>
          {section.lines.slice(from, from + half).map(({ text, bar }, offset) => {
            const index = from + offset;
            const on = index === line;
            return (
              <p
                key={index}
                data-step
                className={`leading-[1.12] font-semibold tracking-[-0.018em] transition-colors duration-150 ${on ? "bg-bright/15 text-white" : numbered ? "text-ink/75" : "text-ink/65"} ${numbered ? "grid grid-cols-[1.15em_minmax(0,1fr)] px-[0.6em] pb-[0.34em]" : "pb-[0.3em]"} ${bare ? "pt-[0.3em]" : ""}`}
              >
                {numbered && (
                  <span
                    aria-hidden
                    className={`${bare ? "" : "pt-[1.7em]"} font-mono text-[0.6em] leading-[1.87] font-medium tracking-normal ${on ? "text-bright" : "text-soft/80"}`}
                  >
                    {bar !== section.lines[index - 1]?.bar && bar + 1}
                  </span>
                )}
                <span className="block text-balance">
                  {words(text).map((word, at) => (
                    // biome-ignore lint/suspicious/noArrayIndexKey: las palabras no cambian de lugar.
                    <Word key={at} word={word} notation={notation} lit={on} bare={bare} />
                  ))}
                </span>
              </p>
            );
          })}
        </div>
      ))}
    </div>
  );
}

interface WordProps {
  word: readonly Syllable[];
  notation: Notation;
  lit: boolean;
  /** Ningún renglón de la parte tiene acordes. */
  bare: boolean;
}

function Word({ word, notation, lit, bare }: WordProps) {
  return (
    <span className="inline-block whitespace-pre">
      {word.map(({ chord, text }, at) => {
        const name = chord && spell(chord, notation);
        return (
          <span
            // biome-ignore lint/suspicious/noArrayIndexKey: las sílabas no cambian de lugar.
            key={at}
            className={`relative inline-block ${bare ? "" : "pt-[0.98em]"}`}
            // Un acorde largo sobre una sílaba corta no tiene que pisar al siguiente.
            style={name ? { minWidth: `${name.length * 0.42 + 0.14}em` } : undefined}
          >
            {name && (
              <span
                aria-hidden
                className={`absolute top-[0.32em] left-0 font-mono text-[0.7em] leading-[1.06] tracking-normal ${lit ? "text-bright" : "text-bright/80"}`}
              >
                {name}
              </span>
            )}
            {text}
          </span>
        );
      })}
    </span>
  );
}

/**
 * Ninguna columna es más angosta que sus acordes: si no, la de al lado los taparía y se leerían otros. Así,
 * cuando no entran, lo que se achica es la letra.
 */
const columns = (bars: number) => {
  if (bars === 1) return "";
  if (bars <= 4) return "chart-2 flat:chart-4";
  return bars <= 8 ? "chart-2 sm:chart-4" : "chart-4";
};

/** Una parte sin letra: su sonido y los acordes de cada compás. */
function Bars({ section, notation, bar, position }: ChartProps) {
  const { chords, wave, start, end } = section;
  const box = useFollow(`${start} ${notation} ${chords.join("|")}`, bar ?? 0, { largest: 60 });
  const whole = useProgress<HTMLDivElement>(() => progress(start, end, position()));
  const length = (end - start) / chords.length;
  return (
    <>
      <div ref={whole} className="p-4 flat:hidden tiny:hidden desk:px-6.5">
        <Wave
          values={wave}
          bar={4.4}
          gap={3.4}
          played="text-bright"
          className="h-18 text-bright/40 tight:h-11 desk:h-24"
        />
      </div>
      <ol
        ref={box as React.RefObject<HTMLOListElement | null>}
        className={`relative grid min-h-0 flex-1 auto-rows-[1fr] gap-px overflow-y-auto overscroll-contain border-t border-line bg-line scrollbar-none ${columns(chords.length)}`}
      >
        {chords.map((names, index) => (
          <Bar
            // biome-ignore lint/suspicious/noArrayIndexKey: los compases no cambian de lugar.
            key={index}
            number={index + 1}
            chords={names.split(" ").map((name) => spell(name, notation))}
            state={bar === undefined || index > bar ? "ahead" : index === bar ? "now" : "past"}
            done={() => progress(start + index * length, start + (index + 1) * length, position())}
          />
        ))}
      </ol>
    </>
  );
}

interface BarProps {
  number: number;
  chords: readonly string[];
  state: "past" | "now" | "ahead";
  done: () => number;
}

function Bar({ number, chords, state, done }: BarProps) {
  const now = state === "now";
  const cell = useProgress<HTMLLIElement>(() => (now ? done() : 0));
  const color = { past: "text-ink/45", now: "text-white", ahead: "text-ink/75" }[state];
  return (
    <li
      ref={cell}
      data-step
      className={`relative grid place-items-center bg-deep px-[0.3em] py-[0.42em] font-mono leading-none font-semibold tracking-[-0.06em] ${color}`}
    >
      {now && (
        <span aria-hidden className="absolute inset-0 overflow-hidden bg-bright/13">
          <span className="playhead absolute inset-y-0 right-full w-full border-r-2 border-bright bg-bright/26" />
        </span>
      )}
      <span
        aria-hidden
        className={`absolute top-2.5 left-3 text-sm leading-none font-medium tracking-normal ${now ? "text-pale" : "text-soft/80"}`}
      >
        {number}
      </span>
      <span className="relative flex gap-[0.32em] whitespace-nowrap">
        {chords.map((name, at) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: los acordes no cambian de lugar.
          <span key={at}>{name}</span>
        ))}
      </span>
    </li>
  );
}
