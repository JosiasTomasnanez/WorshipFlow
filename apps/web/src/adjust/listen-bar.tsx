import { Pause, Play } from "lucide-react";
import { useMemo } from "react";
import { progress } from "../live/look";
import { type Recording, toSong } from "../song/recording";
import { type Tone, toneOf } from "../song/tone";
import { minutes } from "../ui/time";
import { useProgress } from "../ui/use-progress";
import { Wave } from "../ui/wave";
import type { Listen } from "./use-listen";

/** Escuchar la canción con el click, siempre a mano mientras se la corrige. */
export function ListenBar({ recording, listen }: { recording: Recording; listen: Listen }) {
  const { on, loading, problem, seconds, from, stop } = listen;
  const { sampleRate } = recording;
  const { sections, timeline } = useMemo(() => toSong(recording), [recording]);
  const base = timeline.cuts[0]?.from ?? 0;
  const [first, last] = [sections[0]?.start ?? 0, sections.at(-1)?.end ?? 0];
  const length = (last - first) / sampleRate;
  const start = (base + first) / sampleRate;
  const frame = () => seconds() * sampleRate - base;
  const strip = useProgress<HTMLDivElement>(() =>
    Math.min(1, Math.max(0, (frame() - first) / (last - first))),
  );
  const Icon = on ? Pause : Play;
  return (
    <section
      aria-label="Escuchar la canción"
      className="sticky bottom-2 z-10 mt-auto rounded-2xl bg-raised p-2 shadow-[0_0.5rem_2rem_black] inset-ring inset-ring-line flat:flex flat:items-center flat:gap-3 flat:p-1.5"
    >
      <div className="flex min-w-0 flex-1 items-center gap-2.5">
        <button
          type="button"
          aria-label={on ? "Pausa" : "Escuchar con el click"}
          onClick={() => (on ? stop() : from(Math.max(start, seconds())))}
          className="key-lit grid size-13 shrink-0 place-items-center rounded-xl transition active:scale-[0.97] flat:size-11"
        >
          <Icon aria-hidden className="size-6 fill-current" />
        </button>
        <div
          ref={strip}
          className="relative flex h-13 min-w-0 flex-1 gap-0.5 overflow-hidden flat:h-11"
        >
          {sections.map((section) => (
            <Strip key={section.start} {...section} tone={toneOf(section)} frame={frame} />
          ))}
          <span aria-hidden className="pointer-events-none absolute inset-0">
            <span className="playhead block size-full border-l-2 border-white" />
          </span>
          {/* Con esto se elige también con el teclado, y un lector de pantalla sabe qué es. */}
          <input
            type="range"
            aria-label="Por dónde escuchar"
            min={0}
            max={Math.round(length)}
            defaultValue={0}
            onChange={(event) => from(start + event.target.valueAsNumber)}
            className="absolute inset-0 size-full cursor-pointer opacity-0"
          />
        </div>
      </div>
      <p
        role="status"
        className="px-1 pt-1.5 text-[0.8125rem] leading-snug text-soft flat:w-44 flat:p-0"
      >
        {problem ?? loading ?? (on ? "Fijate que el click vaya justo con la banda." : null) ?? (
          <span>{`Escuchala con el click · ${minutes(length)}`}</span>
        )}
      </p>
    </section>
  );
}

interface StripProps {
  tone: Tone;
  bars: number;
  wave: readonly number[];
  start: number;
  end: number;
  frame: () => number;
}

function Strip({ tone, bars, wave, start, end, frame }: StripProps) {
  const box = useProgress<HTMLSpanElement>(() =>
    frame() >= end ? 1 : progress(start, end, frame()),
  );
  return (
    <span
      ref={box}
      data-tone={tone}
      className="clip flex min-w-0 basis-0 rounded-md px-0.5 py-1.5"
      style={{ flexGrow: bars }}
    >
      <Wave
        values={wave}
        bar={2}
        gap={1.5}
        played="text-bright"
        className="flex-1 text-bright/45"
      />
    </span>
  );
}
