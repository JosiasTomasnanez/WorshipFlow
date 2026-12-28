import {
  Archive,
  ArrowLeftRight,
  Cable,
  ChevronRight,
  CloudDownload,
  Footprints,
  Gauge,
  Guitar,
  Info,
  Lightbulb,
  ListChecks,
  Mic,
  Piano,
  Plus,
  Users,
} from "lucide-react";
import { useMemo, useState } from "react";
import { leader } from "../band/leader";
import { noted } from "../copy/backup";
import { useFolderNews } from "../load/use-folder";
import { type About, everySong } from "../setlist/about";
import { FirstSetlist, SetlistRow } from "../setlist/setlist-row";
import { NEW } from "../setlist/use-setlist-edit";
import { savedNotation } from "../song/chords";
import { HYMN } from "../song/demo";
import type { Recording } from "../song/recording";
import { inOrder, isPast, type Setlist } from "../song/setlist";
import { SplitNews } from "../split/split-news";
import { useSamePlace } from "../ui/use-same-place";
import { Brand } from "./brand";
import { Cover } from "./cover";
import { FinderBar, useFinder } from "./finder";
import { useFresh } from "./fresh";
import { NextSetlist } from "./next-setlist";
import { Install } from "./status";
import { Tile } from "./tile";

const FOLDER = "#carpeta";
const BACKUP = "#copia";
const OTHERS = [
  ...(leader ? [{ href: "#banda", icon: Users, tone: "interlude", title: "Banda conectada" }] : []),
  ...(leader
    ? [
        {
          href: "#pasar",
          icon: ArrowLeftRight,
          tone: "chorus",
          title: "Pasar por el wifi",
        },
      ]
    : []),
  { href: "#antes", icon: ListChecks, tone: "ready", title: "Antes de tocar" },
  { href: FOLDER, icon: CloudDownload, tone: "verse", title: "Carpeta de Drive" },
  { href: "#voz", icon: Mic, tone: "chorus", title: "Voz guía" },
  { href: "#afinador", icon: Guitar, tone: "interlude", title: "Afinador" },
  { href: "#pedales", icon: Footprints, tone: "bridge", title: "Pedales y teclas" },
  // En un celu no hay más que dos: se llega igual desde «Antes de tocar», si el equipo dice tener más.
  ...(matchMedia("(any-pointer: fine)").matches
    ? [
        { href: "#salidas", icon: Cable, tone: "interlude", title: "Salidas a la consola" },
        { href: "#avisos", icon: Lightbulb, tone: "ready", title: "Letra y luces" },
      ]
    : []),
  { href: BACKUP, icon: Archive, tone: "base", title: "Copia de todo" },
  { href: "#pianista", icon: Piano, tone: "chorus", title: "Himno de ejemplo" },
  { href: "#prueba", icon: Gauge, tone: "prechorus", title: "Probar este equipo" },
  { href: "#acerca", icon: Info, tone: "base", title: "Acerca de" },
];

/** En un celu van de a tres o de a cuatro, lo que deje la última fila más llena. Con lugar, en dos filas. */
const ACROSS = `${OTHERS.length % 3 === 0 ? "grid-cols-3" : "grid-cols-4"} ${OTHERS.length > 10 ? "sm:grid-cols-6" : OTHERS.length > 8 ? "sm:grid-cols-5" : "sm:grid-cols-4"}`;

interface LibraryProps {
  songs: readonly Recording[];
  setlists: readonly Setlist[];
}

/** Lo que viene y las canciones de este equipo. Se toca uno y queda listo para empezar. */
export function Library({ songs, setlists }: LibraryProps) {
  const every = useMemo(() => everySong(songs), [songs]);
  // El himno de ejemplo está más abajo.
  const own = useMemo(() => new Map([...every].filter(([id]) => id !== HYMN)), [every]);
  const finder = useFinder(own, setlists);
  const { found, useful, sort, lastTime } = finder;
  useSamePlace("inicio");
  const fresh = useFresh();
  const news = useFolderNews();
  const [notation] = useState(savedNotation);
  const [unsaved] = useState(() => {
    const before = noted()?.songs ?? {};
    return songs.filter(({ id }) => !(id in before)).length;
  });
  const newsOf = (href: string) => {
    if (href === FOLDER && news > 0) return news === 1 ? "1 nueva" : `${news} nuevas`;
    return href === BACKUP && unsaved > 0 ? `${unsaved} sin guardar` : undefined;
  };
  return (
    <main data-fresh={fresh || undefined} className="glow relative min-h-dvh overflow-x-clip">
      <div className="screen-pad relative mx-auto flex min-h-dvh max-w-7xl flex-col gap-6 desk:gap-5">
        <header className="flex items-start justify-between gap-4">
          <Brand />
          <a
            href="#cargar"
            aria-label="Cargar una canción"
            className="key inline-flex min-h-11 shrink-0 items-center gap-2 rounded-xl pr-4 pl-3 font-semibold tracking-tight transition active:scale-[0.97] desk:key-lit"
          >
            <Plus aria-hidden className="size-5" />
            Cargar
          </a>
        </header>

        <div className="flex flex-1 flex-col gap-9 desk:grid desk:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] desk:items-start desk:gap-12">
          <Setlists songs={every} setlists={setlists} />

          <div className="flex flex-col gap-9">
            <section aria-label="Canciones" className="flex flex-col gap-4">
              <SplitNews songs={songs} />
              <div className="flex min-h-11 flex-wrap items-center gap-x-4 gap-y-2.5">
                <h2 className="mr-auto shrink-0 text-[1.375rem] font-semibold tracking-tight">
                  {songs.length === 1 ? "1 canción" : `${songs.length} canciones`}
                </h2>
                {useful && <FinderBar {...finder} />}
              </div>
              <ul className="grid grid-cols-[repeat(auto-fill,minmax(min(9.5rem,44%),1fr))] gap-x-3.5 gap-y-6">
                {found.map(([id, song], index) => (
                  <Cover
                    key={id}
                    {...{ id, song, notation, index }}
                    last={sort === "last" ? lastTime(id) : ""}
                  />
                ))}
              </ul>
              {found.length === 0 && (
                <p role="status" className="py-6 text-center text-soft">
                  No hay ninguna así.
                </p>
              )}
            </section>

            <nav className="flex flex-col gap-2.5">
              <Install />
              <div className={`grid gap-2.5 ${ACROSS}`}>
                {OTHERS.map((other) => (
                  <Tile key={other.href} {...other} news={newsOf(other.href)} />
                ))}
              </div>
            </nav>
          </div>
        </div>
      </div>
    </main>
  );
}

/** Los que siguen, en el inicio. Los demás están en su pantalla. */
const NEXT = 3;

interface SetlistsProps extends Pick<LibraryProps, "setlists"> {
  songs: ReadonlyMap<string, About>;
}

function Setlists({ songs, setlists }: SetlistsProps) {
  const [now] = useState(() => new Date());
  const coming = inOrder(setlists, now).filter((setlist) => !isPast(setlist, now));
  const [first, ...others] = coming.slice(0, NEXT);
  const some = setlists.length > (first ? 1 : 0) + others.length;
  return (
    <section aria-label="Repertorios" className="flex flex-col gap-4 desk:sticky desk:top-(--edge)">
      {first ? <NextSetlist setlist={first} songs={songs} now={now} /> : <FirstSetlist tall />}
      {others.length > 0 && (
        <ul className="grid gap-2.5 sm:grid-cols-2 desk:grid-cols-1">
          {others.map((setlist) => (
            <SetlistRow key={setlist.id} setlist={setlist} songs={songs} now={now} />
          ))}
        </ul>
      )}
      {setlists.length > 0 && (
        <div className="flex flex-wrap gap-2.5">
          {some && (
            <a href="#repertorios" className={BESIDE}>
              {`Repertorios (${setlists.length})`}
              <ChevronRight aria-hidden className="size-4.5" />
            </a>
          )}
          <a href={NEW} aria-label="Repertorio nuevo" className={BESIDE}>
            <Plus aria-hidden className="size-4.5" />
            {some ? "Nuevo" : "Repertorio nuevo"}
          </a>
        </div>
      )}
    </section>
  );
}

const BESIDE =
  "key inline-flex min-h-11 flex-1 items-center justify-center gap-2 rounded-xl px-4 font-semibold tracking-tight whitespace-nowrap transition active:scale-[0.98]";
