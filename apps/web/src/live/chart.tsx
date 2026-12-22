import { useEffect } from "react";
import { type Notation, type Syllable, spell, words } from "../song/chords";
import type { Section } from "../song/demo";
import { useFit } from "../ui/use-fit";

interface ChartProps {
  section: Section;
  notation: Notation;
  /** Renglón y compás por los que va, si está sonando. */
  line?: number | undefined;
  bar?: number | undefined;
  /** Tamaño máximo de la letra, en píxeles. */
  largest?: number;
}

/** La letra con sus acordes, o los compases si la parte es instrumental. */
export function Chart({ section, notation, line, bar, largest = 60 }: ChartProps) {
  const box = useFit<HTMLDivElement>(`${section.start} ${notation}`, largest);
  const sung = section.lines.length > 0;
  const step = (sung ? line : bar) ?? 0;

  // Si no entra entera, se acompaña lo que va sonando. No se usa `scrollIntoView` porque también
  // movería la página que contiene a esta.
  // biome-ignore lint/correctness/useExhaustiveDependencies: otra parte empieza desde arriba.
  useEffect(() => {
    const element = box.current;
    const current = element?.querySelectorAll<HTMLElement>("[data-step]")[step];
    if (!element || !current) return;
    const top = current.offsetTop - (element.clientHeight - current.offsetHeight) / 2;
    element.scrollTo({ top, behavior: "smooth" });
  }, [box, step, section]);

  return (
    <div
      ref={box}
      className="relative flex min-h-0 flex-col justify-center-safe overflow-y-auto overscroll-contain"
    >
      {sung ? (
        section.lines.map((text, index) => (
          <p
            key={text}
            data-step
            className={`pb-[0.3em] leading-[1.15] font-medium transition-opacity ${line === undefined || line === index ? "" : "opacity-60"}`}
          >
            {words(text).map((word, at) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: las palabras no cambian de lugar.
              <Word key={at} word={word} notation={notation} />
            ))}
          </p>
        ))
      ) : (
        <ol className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {section.chords.map((names, index) => (
            <li
              // biome-ignore lint/suspicious/noArrayIndexKey: los compases no cambian de lugar.
              key={index}
              data-step
              className={`flex items-center justify-evenly rounded-xl px-2 py-[0.5em] leading-none font-bold transition-colors ${index === bar ? "bg-bright text-ground" : "bg-raised text-bright"}`}
            >
              {names.split(" ").map((name) => (
                <span key={name}>{spell(name, notation)}</span>
              ))}
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

function Word({ word, notation }: { word: readonly Syllable[]; notation: Notation }) {
  return (
    <span className="inline-block whitespace-pre">
      {word.map(({ chord, text }) => {
        const name = chord && spell(chord, notation);
        return (
          <span
            key={`${chord}-${text}`}
            className="relative inline-block pt-[0.95em]"
            // Un acorde largo sobre una sílaba corta no tiene que pisar al siguiente.
            style={name ? { minWidth: `${name.length * 0.42 + 0.2}em` } : undefined}
          >
            {name && (
              <span
                aria-hidden
                className="absolute top-0 left-0 text-[0.72em] leading-[1.3] font-bold text-bright"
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
