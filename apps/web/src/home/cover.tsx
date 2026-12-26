import { SlidersHorizontal } from "lucide-react";
import { useMemo } from "react";
import type { About } from "../setlist/about";
import { type Notation, spell } from "../song/chords";
import { useMaking } from "../song/workshop";
import { makingText } from "../ui/making";
import { minutes } from "../ui/time";
import { Disc } from "./disc";

interface CoverProps {
  id: string;
  song: About;
  /** Hace cuánto fue, si es lo que están mirando. */
  last: string;
  notation: Notation;
  /** Su lugar en la lista: al abrir la app van entrando una atrás de la otra. */
  index: number;
}

/** Las que siguen ya no se ven al abrir. */
const SEEN = 8;

/** Una canción con su tapa. Se toca y queda lista para empezar. */
export function Cover({ id, song, last, notation, index }: CoverProps) {
  const { title, credits, key, tempo, seconds, parts, unready, manner } = song;
  const making = makingText(useMaking(id, manner));
  const songs = useMemo(() => [parts], [parts]);
  const letter = key && spell(key, notation);
  return (
    <li
      style={index < SEEN ? { animationDelay: `${150 + index * 45}ms` } : undefined}
      className={`relative min-w-0 max-sm:only:col-span-full ${index < SEEN ? "rise" : ""}`}
    >
      <a
        href={`#tocar/${id}`}
        className="group flex flex-col rounded-[1.25rem] transition-[scale] duration-200 active:scale-[0.97]"
      >
        <span className="mt-2.5 line-clamp-2 text-[1.0625rem] leading-tight font-semibold tracking-tight wrap-anywhere">
          {title}
        </span>
        <span className="mt-1 flex min-w-0 items-baseline gap-2 text-[0.8125rem] leading-snug text-soft">
          <span className="shrink-0 font-mono">{minutes(seconds)}</span>
          {unready ? (
            <span data-tone="careful" className="truncate text-bright">
              {unready}
            </span>
          ) : (
            <span className="truncate">{making ?? (last || credits)}</span>
          )}
        </span>
        <span className="cover order-first block rounded-[1.25rem] p-[7%]">
          <Disc
            songs={songs}
            record={id}
            {...{ lines: 108, inner: 48, thick: 2 }}
            className="mx-auto max-w-72"
          >
            <span className="grid justify-items-center leading-none">
              {letter && (
                <span
                  className={`font-semibold tracking-[-0.04em] ${letter.length > 3 ? "text-[13cqw]" : "text-[19cqw]"}`}
                >
                  {letter}
                </span>
              )}
              <span
                className={`font-mono text-soft ${letter ? "mt-[3cqw] text-[max(0.6875rem,8cqw)]" : "text-[13cqw]"}`}
              >
                {tempo}
              </span>
            </span>
          </Disc>
        </span>
      </a>
      <a
        href={`#ajustar/${id}`}
        aria-label={`Ajustar ${title}`}
        className="absolute top-0 right-0 grid size-11 place-items-center rounded-[1.25rem] text-soft transition hover:text-ink active:scale-90"
      >
        <SlidersHorizontal aria-hidden className="size-4.5" />
      </a>
    </li>
  );
}
