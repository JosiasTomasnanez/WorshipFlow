import { Plus } from "lucide-react";
import { useDeferredValue, useMemo, useState } from "react";
import { finds, MANY } from "../home/glance";
import { type Notation, spell } from "../song/chords";
import { Button } from "../ui/button";
import { SearchBox } from "../ui/search-box";
import { Sheet } from "../ui/sheet";
import { minutes } from "../ui/time";
import type { About } from "./about";

interface PickSheetProps {
  title?: string;
  detail?: string;
  songs: ReadonlyMap<string, About>;
  /** Las que ya están en el repertorio. */
  used: ReadonlySet<string>;
  notation: Notation;
  /** Las elegidas, en el orden en que las tocaron. */
  onPick: (songs: readonly string[]) => void;
  /** A dónde se va a cargar una que todavía no está. */
  load?: { href: string; onClick: () => void };
  onClose: () => void;
}

/** Elegir canciones para el repertorio: varias de una vez, en el orden en que van. */
export function PickSheet(props: PickSheetProps) {
  const { title = "Agregar canciones", detail = "Tocalas en el orden en que van." } = props;
  const { songs, used, notation, onPick, load, onClose } = props;
  const [chosen, setChosen] = useState<readonly string[]>([]);
  const [text, setText] = useState("");
  const wanted = useDeferredValue(text);
  const found = useMemo(() => {
    const matches = finds(wanted);
    return [...songs].filter(([, song]) => matches(song));
  }, [songs, wanted]);
  const toggle = (id: string) =>
    setChosen((now) => (now.includes(id) ? now.filter((one) => one !== id) : [...now, id]));
  return (
    <Sheet title={title} detail={detail} onClose={onClose}>
      {(close) => (
        <div className="space-y-4">
          {songs.size > MANY && <SearchBox value={text} onChange={setText} />}
          <ul className="grid grid-cols-1 gap-2">
            {found.map(([id, { title, credits, key, tempo, seconds }]) => {
              const place = chosen.indexOf(id);
              return (
                <li key={id}>
                  <button
                    type="button"
                    aria-pressed={place >= 0}
                    onClick={() => toggle(id)}
                    className="group flex w-full items-center gap-3 rounded-2xl bg-deep px-3.5 py-3 text-left inset-ring inset-ring-line aria-pressed:bg-white/14 aria-pressed:inset-ring-soft"
                  >
                    <span className="min-w-0 flex-1">
                      <span className="line-clamp-2 text-lg leading-tight font-semibold tracking-tight wrap-anywhere">
                        {title}
                      </span>
                      <span className="mt-1 flex items-baseline gap-2.5 text-[0.875rem] leading-snug text-soft">
                        <span className="shrink-0 font-mono text-[0.8125rem]">
                          {key && (
                            <b className="mr-2 font-semibold text-ink">{spell(key, notation)}</b>
                          )}
                          {`${tempo} · ${minutes(seconds)}`}
                        </span>
                        <span className="truncate">{used.has(id) ? "Ya está" : credits}</span>
                      </span>
                    </span>
                    {/* El número dice en qué lugar va a quedar. */}
                    <span
                      aria-hidden
                      className="grid size-8 shrink-0 place-items-center rounded-full font-mono font-semibold text-soft inset-ring inset-ring-line group-aria-pressed:key-lit"
                    >
                      {place >= 0 ? place + 1 : <Plus className="size-4.5" />}
                    </span>
                    {place >= 0 && <span className="sr-only">{`, va ${place + 1}ª`}</span>}
                  </button>
                </li>
              );
            })}
          </ul>
          {found.length === 0 && (
            <p role="status" className="py-4 text-center text-soft">
              No hay ninguna que se llame así.
            </p>
          )}
          {load && (
            <a {...load} className="flex min-h-11 items-center gap-2.5 px-1 text-soft">
              <Plus aria-hidden className="size-5" />
              Cargar otra canción
            </a>
          )}
          {chosen.length > 0 && (
            <div className="sticky bottom-0 bg-ground pt-3 pb-[max(1rem,env(safe-area-inset-bottom))]">
              <Button
                main
                className="w-full"
                onClick={() => {
                  onPick(chosen);
                  close();
                }}
              >
                {chosen.length === 1 ? "Agregar 1 canción" : `Agregar ${chosen.length} canciones`}
              </Button>
            </div>
          )}
        </div>
      )}
    </Sheet>
  );
}
