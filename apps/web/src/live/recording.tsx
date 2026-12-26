import { useLayoutEffect, useRef } from "react";
import type { Measure, Part } from "../song/arrangement";
import { type Notation, plain, spell } from "../song/chords";
import { toneOf } from "../song/tone";
import { glide } from "../ui/motion";
import { bars, beats } from "../ui/time";
import { TouchButton } from "../ui/touch-button";
import { useProgress } from "../ui/use-progress";
import { useSize } from "../ui/use-size";
import { Wave } from "../ui/wave";
import { progress } from "./look";

interface RecordingProps {
  measures: readonly Measure[];
  parts: readonly Part[];
  notation: Notation;
  /** El compás elegido o, mientras suena, el que se está oyendo. */
  bar: number;
  /** Cuadro que se está oyendo, si está sonando. */
  position: (() => number) | null;
  onPick: (bar: number) => void;
}

/** La grabación compás por compás, separada en sus partes: ahí se elige dónde empieza cada una. */
export function Recording({ measures, parts, notation, bar, position, onPick }: RecordingProps) {
  const [box, { width }] = useSize<HTMLDivElement>();
  const open = useRef(false);
  // Al cortar o al girar el equipo todo se corre: el compás elegido no se tiene que perder de vista.
  // biome-ignore lint/correctness/useExhaustiveDependencies: el compás y las partes mueven todo.
  useLayoutEffect(() => {
    if (!width) return;
    // Al abrirla ya está en su lugar. Después se desliza, así se entiende qué se movió.
    const behavior = open.current ? glide() : "instant";
    open.current = true;
    const list = box.current?.parentElement;
    const cell = box.current?.querySelector("[aria-current]")?.getBoundingClientRect();
    if (!list || !cell) return;
    const { top, bottom, height } = list.getBoundingClientRect();
    if (cell.top >= top && cell.bottom <= bottom) return;
    list.scrollBy({ top: cell.top - top - (height - cell.height) / 3, behavior });
  }, [bar, parts, width]);

  return (
    <div ref={box} className="@container space-y-4 desk:space-y-5">
      {parts.map((part, index) => {
        const { bar: first, name, early } = part;
        const own = measures.slice(first, parts[index + 1]?.bar);
        const sung = own.some((measure) => measure.lines.length > 0);
        const size = bars(own.length);
        return (
          <section key={first} data-tone={toneOf(part)} aria-label={name}>
            <h3 className="flex flex-wrap items-baseline justify-between gap-x-3 px-0.5 pb-1.5 text-sm desk:text-base">
              <span className="font-semibold text-bright">{name}</span>
              <span className="text-soft">
                {early > 0 ? `entra ${beats(early)} antes · ${size}` : size}
              </span>
            </h3>
            <ol className="grid grid-cols-4 gap-1 @xl:grid-cols-8 desk:gap-1.5">
              {own.map((measure, at) => (
                <li key={measure.start} className="min-w-0">
                  <Cell
                    measure={measure}
                    number={first + at + 1}
                    notation={notation}
                    sung={sung}
                    on={first + at === bar}
                    position={position}
                    onPick={() => onPick(first + at)}
                  />
                </li>
              ))}
            </ol>
          </section>
        );
      })}
    </div>
  );
}

interface CellProps {
  measure: Measure;
  number: number;
  notation: Notation;
  /** Su parte tiene letra: se deja el renglón, aunque acá no empiece ninguno. */
  sung: boolean;
  on: boolean;
  position: (() => number) | null;
  onPick: () => void;
}

function Cell({ measure, number, notation, sung, on, position, onPick }: CellProps) {
  const chords = measure.chords
    .split(" ")
    .map((chord) => spell(chord, notation))
    .join(" ");
  return (
    <TouchButton
      means={`compás ${number}`}
      aria-label={`Compás ${number}`}
      aria-current={on ? "step" : undefined}
      onTap={onPick}
      className={`relative flex w-full flex-col gap-1 overflow-hidden rounded-lg p-1.5 text-left leading-none transition-colors desk:p-2 ${sung ? "h-17 desk:h-20" : "h-13 desk:h-15"} ${on ? "bg-bright/35" : "bg-bright/12"}`}
    >
      <span className="flex items-baseline justify-between gap-1 font-mono">
        <span className="text-[0.6875rem] text-soft">{number}</span>
        <span className="truncate text-[0.8125rem] font-semibold text-pale desk:text-[0.9375rem]">
          {chords}
        </span>
      </span>
      <Wave values={measure.wave} bar={2} gap={1.7} className="min-h-0 flex-1 text-bright/75" />
      {sung && (
        <span className="h-3.5 shrink-0 truncate text-[0.6875rem] text-ink/90 desk:text-[0.8125rem]">
          {plain(measure.lines[0] ?? "")}
        </span>
      )}
      {on && position && <Needle measure={measure} position={position} />}
      {on && (
        <span
          aria-hidden
          className="absolute inset-0 rounded-[inherit] border-[2.5px] border-white"
        />
      )}
    </TouchButton>
  );
}

function Needle({ measure, position }: { measure: Measure; position: () => number }) {
  const line = useProgress<HTMLSpanElement>(() => progress(measure.start, measure.end, position()));
  return (
    <span ref={line} aria-hidden className="absolute inset-0">
      <span className="playhead block size-full border-l-[2.5px] border-white" />
    </span>
  );
}
