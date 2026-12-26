import { PencilLine, Play, Plus } from "lucide-react";
import { useMemo, useState } from "react";
import { type About, aboutEntry, lastingAll, songCount } from "../setlist/about";
import { savedNotation, spell } from "../song/chords";
import { type Entry, headline, poster, type Setlist } from "../song/setlist";
import { minutes } from "../ui/time";
import { Disc } from "./disc";
import type { Played } from "./glance";

interface NextSetlistProps {
  setlist: Setlist;
  songs: ReadonlyMap<string, About>;
  now: Date;
}

/** Un momento sin canción también ocupa su lugar en la vuelta. */
const MOMENT: readonly Played[] = [{ kind: "endless", bars: 6, wave: [] }];
const NOTHING: readonly Played[] = [];

const playedIn = (entry: Entry, songs: ReadonlyMap<string, About>) =>
  "moment" in entry ? MOMENT : (aboutEntry(entry, songs)?.parts ?? NOTHING);

/** Todo lo que se va a tocar, para dibujarlo en un disco. */
export function useWhole({ entries }: Setlist, songs: ReadonlyMap<string, About>) {
  return useMemo(() => entries.map((entry) => playedIn(entry, songs)), [entries, songs]);
}

/** Las que se nombran al lado del disco. Con más, las canciones de abajo quedarían muy lejos. */
const NAMED = 8;

/** El repertorio que viene: su disco es la reunión entera, y se toca desde el medio. */
export function NextSetlist({ setlist, songs, now }: NextSetlistProps) {
  const { id, entries } = setlist;
  const whole = useWhole(setlist, songs);
  const [notation] = useState(savedNotation);
  const { over, title } = poster(setlist, now);
  const full = headline(setlist, now).title;
  const empty = entries.length === 0;
  const shown = entries.length > NAMED ? entries.slice(0, NAMED - 1) : entries;
  const more = entries.length - shown.length;
  const Mark = empty ? Plus : Play;
  return (
    <article className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] sm:gap-x-8 sm:gap-y-3 desk:grid-cols-1 desk:gap-4">
      <header className="flex items-end justify-between gap-3 sm:col-start-2 sm:self-end desk:col-start-1">
        <div className="min-w-0">
          {over && <p className="truncate text-[0.9375rem] text-soft">{over}</p>}
          <h3 className="mt-0.5 line-clamp-2 text-[2.375rem] leading-none font-bold tracking-[-0.05em] wrap-anywhere max-[340px]:text-3xl desk:text-5xl">
            {title}
          </h3>
          <p className="mt-1.5 font-mono text-[0.8125rem] text-soft">
            {empty
              ? "Todavía sin canciones"
              : `${songCount(entries)} · ${minutes(lastingAll(entries, songs))}`}
          </p>
        </div>
        <a
          href={`#repertorio/${id}`}
          aria-label={`Cambiar ${full}`}
          className="key grid size-11 shrink-0 place-items-center rounded-xl transition active:scale-[0.96]"
        >
          <PencilLine aria-hidden className="size-5" />
        </a>
      </header>
      <a
        href={`${empty ? "#repertorio" : "#vivo"}/${id}`}
        aria-label={empty ? `Elegir las canciones de ${full}` : `Tocar ${full}`}
        className="group mx-auto block w-full max-w-[min(100%,58dvh)] rounded-full transition-[scale] duration-300 active:scale-[0.98] sm:col-start-1 sm:row-span-2 sm:row-start-1 sm:max-w-[min(100%,72dvh)] desk:row-span-1 desk:row-start-2 desk:max-w-[min(100%,50dvh)]"
      >
        <Disc
          songs={whole}
          record={id}
          {...{ lines: 232, inner: 57, thick: 1.5 }}
          turning
          className="arrive"
        >
          <span className="arrive-late grid aspect-square w-[30cqw] place-items-center rounded-full key-lit shadow-[0_0_3.5rem_-0.375rem_rgb(220_230_245/0.55)] transition-[scale] duration-300 group-hover:scale-105">
            <Mark
              aria-hidden
              className={`size-[42%] ${empty ? "" : "translate-x-[6%] fill-current stroke-none"}`}
            />
          </span>
        </Disc>
      </a>
      {!empty && (
        <ol className="sm:col-start-2 sm:self-start desk:col-start-1 desk:columns-2 desk:gap-7">
          {shown.map((entry, index) => {
            const about = aboutEntry(entry, songs);
            const missing = "song" in entry && !about;
            return (
              <li
                key={entry.id}
                style={{ animationDelay: `${250 + index * 45}ms` }}
                className="rise flex h-10 break-inside-avoid items-center gap-3 border-t border-line"
              >
                <span className="w-4 shrink-0 font-mono text-xs text-soft">{index + 1}</span>
                <span className="min-w-0 flex-1 truncate font-semibold tracking-tight">
                  {about?.title ?? entry.title}
                </span>
                {missing ? (
                  <span data-tone="careful" className="shrink-0 text-[0.8125rem] text-bright">
                    No está
                  </span>
                ) : (
                  <span className="shrink-0 font-mono text-[0.8125rem] text-soft">
                    {about?.key && spell(about.key, notation)}
                  </span>
                )}
              </li>
            );
          })}
          {more > 0 && (
            <li className="flex h-10 items-center border-t border-line pl-7 text-[0.9375rem] text-soft">
              {`y ${more} más`}
            </li>
          )}
        </ol>
      )}
    </article>
  );
}
