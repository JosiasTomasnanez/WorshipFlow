import { ArrowRight } from "lucide-react";
import { useRef } from "react";
import type { Song } from "../song/demo";
import { press } from "../ui/press";
import { useFrame } from "../ui/use-frame";
import { sectionAt } from "./look";
import type { Stage } from "./stage";

interface StripProps {
  song: Song;
  stage: Stage | null;
  current: number;
  queued: number | null;
}

/** La canción entera de un vistazo. Cada parte ocupa según lo que dura, y se toca para ir. */
export function Strip({ song, stage, current, queued }: StripProps) {
  const progress = useRef<HTMLSpanElement>(null);
  useFrame(() => {
    if (!progress.current || !stage) return;
    const position = stage.position();
    const { start, end } = song.sections[current] as Song["sections"][number];
    const inside = sectionAt(song, position) === current;
    const done = inside ? Math.max(0, (position - start) / (end - start)) : 0;
    progress.current.style.transform = `scaleX(${Math.min(1, done)})`;
  });

  return (
    <ol className="grid grid-cols-4 gap-1.5 sm:flex sm:flex-wrap" aria-label="Partes de la canción">
      {song.sections.map((section, index) => {
        const active = index === current;
        const colors = active ? "bg-bright text-ground" : "bg-raised text-ink";
        const mark = index === queued ? "outline-3 -outline-offset-3 outline-bright" : "";
        return (
          <li key={section.start} data-tone={section.kind} style={{ flexGrow: section.bars }}>
            <button
              type="button"
              disabled={!stage}
              aria-current={active ? "step" : undefined}
              {...press(() => stage?.goTo(index))}
              className={`relative flex h-12 w-full items-center justify-center gap-1 rounded-xl px-1 text-[0.95rem] leading-[1.05] font-semibold transition-colors sm:px-3 flat:h-10 flat:px-2 tight:h-10 tight:text-sm ${colors} ${mark}`}
            >
              {index === queued && <ArrowRight aria-hidden className="size-4 shrink-0" />}
              <span lang="es" className="line-clamp-2 min-w-0 hyphens-auto">
                {section.name}
              </span>
              {active && (
                <span
                  aria-hidden
                  className="absolute inset-x-2.5 bottom-1.5 h-1 overflow-hidden rounded-full bg-ground/25 flat:bottom-1 tight:bottom-1"
                >
                  <span
                    ref={progress}
                    className="block h-full origin-left rounded-full bg-ground"
                    style={{ transform: "scaleX(0)" }}
                  />
                </span>
              )}
            </button>
          </li>
        );
      })}
    </ol>
  );
}
