import { Gauge, Info, Piano, Plus, Search, SlidersHorizontal } from "lucide-react";
import { useDeferredValue, useMemo, useState } from "react";
import type { Recording } from "../song/recording";
import { minutes } from "../ui/time";
import { finds, glance } from "./glance";
import { Install, SavedOffline } from "./status";
import { Strip } from "./strip";

/** Con más de estas, buscarla escribiendo es más rápido que deslizar la lista. */
const MANY = 8;

const OTHERS = [
  { href: "#pianista", icon: Piano, title: "Himno de ejemplo" },
  { href: "#prueba", icon: Gauge, title: "Probar este equipo" },
  { href: "#acerca", icon: Info, title: "Acerca de" },
] as const;

/** Las canciones cargadas en este equipo. Se toca una y queda lista para empezar. */
export function Library({ songs }: { songs: readonly Recording[] }) {
  const [text, setText] = useState("");
  const wanted = useDeferredValue(text);
  const found = useMemo(() => songs.filter(finds(wanted)), [songs, wanted]);
  return (
    <main className="screen-pad mx-auto flex min-h-dvh max-w-6xl flex-col gap-5 sm:gap-7 flat:gap-4">
      <header className="flex items-start justify-between gap-4">
        <div>
          <h1 className="text-[2rem] leading-none font-bold tracking-[-0.045em] sm:text-5xl flat:text-3xl">
            WorshipFlow
          </h1>
          <SavedOffline />
          <Install />
        </div>
        <a
          href="#cargar"
          aria-label="Cargar una canción"
          className="key-lit inline-flex min-h-12 shrink-0 items-center gap-2 rounded-xl pr-5 pl-4 text-lg font-semibold tracking-tight transition active:scale-[0.98]"
        >
          <Plus aria-hidden className="size-5" />
          Cargar
        </a>
      </header>

      <section aria-label="Canciones" className="flex flex-col gap-3">
        <div className="flex min-h-11 items-center justify-between gap-4">
          <h2 className="shrink-0 text-[0.9375rem] text-soft">
            {songs.length === 1 ? "1 canción" : `${songs.length} canciones`}
          </h2>
          {songs.length > MANY && (
            <label className="flex min-w-0 flex-1 items-center gap-2 rounded-xl bg-deep px-3 inset-ring inset-ring-line focus-within:inset-ring-soft sm:max-w-xs">
              <Search aria-hidden className="size-5 shrink-0 text-soft" />
              <input
                type="search"
                aria-label="Buscar una canción"
                placeholder="Buscar"
                value={text}
                autoComplete="off"
                autoCorrect="off"
                spellCheck={false}
                enterKeyHint="search"
                onChange={(event) => setText(event.target.value)}
                className="h-11 min-w-0 flex-1 bg-transparent text-base outline-none placeholder:text-soft"
              />
            </label>
          )}
        </div>
        <ul className="grid grid-cols-1 gap-2.5 lg:grid-cols-2 lg:gap-3">
          {found.map((song) => (
            <Row key={song.id} song={song} />
          ))}
        </ul>
        {found.length === 0 && (
          <p role="status" className="py-6 text-center text-soft">
            No hay ninguna que se llame así.
          </p>
        )}
      </section>

      <nav className="mt-auto grid gap-2 pt-2 sm:grid-cols-3 sm:gap-3">
        {OTHERS.map(({ href, icon: Icon, title }) => (
          <a
            key={href}
            href={href}
            className="flex min-h-12 items-center gap-3 rounded-xl px-4 text-soft inset-ring inset-ring-line transition hover:text-ink active:scale-[0.98]"
          >
            <Icon aria-hidden className="size-5 shrink-0" />
            {title}
          </a>
        ))}
      </nav>
    </main>
  );
}

function Row({ song }: { song: Recording }) {
  const { id, title, credits } = song;
  const { key, tempo, seconds, parts, unready } = useMemo(() => glance(song), [song]);
  return (
    <li className="flex overflow-hidden rounded-2xl bg-deep inset-ring inset-ring-line">
      <a
        href={`#tocar/${id}`}
        className="min-w-0 flex-1 p-3.5 pr-2 outline-offset-[-3px] transition hover:bg-white/4 active:bg-white/8 sm:p-4 sm:pr-2"
      >
        <span className="line-clamp-2 text-xl leading-tight font-semibold tracking-tight wrap-anywhere">
          {title}
        </span>
        <span className="mt-1 flex items-baseline gap-2.5 text-[0.875rem] leading-snug text-soft">
          <span className="shrink-0 font-mono text-[0.8125rem]">
            {key && <b className="mr-2 font-semibold text-ink">{key}</b>}
            {`${tempo} · ${minutes(seconds)}`}
          </span>
          {unready ? (
            <span data-tone="careful" className="truncate text-bright">
              {unready}
            </span>
          ) : (
            <span className="truncate">{credits}</span>
          )}
        </span>
        <Strip parts={parts} className="mt-2.5 h-8" />
      </a>
      <a
        href={`#ajustar/${id}`}
        aria-label={`Ajustar ${title}`}
        className="grid w-14 shrink-0 place-items-center text-soft outline-offset-[-3px] transition hover:bg-white/4 hover:text-ink active:bg-white/8"
      >
        <SlidersHorizontal aria-hidden className="size-5.5" />
      </a>
    </li>
  );
}
