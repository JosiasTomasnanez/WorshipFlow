import { ListPlus, Trash2 } from "lucide-react";
import { type ReactNode, useEffect, useMemo, useState } from "react";
import { Field } from "../adjust/field";
import { useBuilder } from "../load/use-builder";
import { Working } from "../load/working";
import { NoSong } from "../no-song";
import { type About, everySong } from "../setlist/about";
import { PickSheet } from "../setlist/pick-sheet";
import { savedNotation } from "../song/chords";
import { LONGEST_MEDLEY_TITLE, MOST_SONGS } from "../song/medley";
import type { Recording } from "../song/recording";
import { useAllSongs } from "../song/use-saved";
import { BackLink } from "../ui/back-link";
import { Button } from "../ui/button";
import { PANEL, Page, Title } from "../ui/page";
import { type Change, useDraft } from "../ui/use-draft";
import { useStayPut } from "../ui/use-stay-put";
import { useWakeLock } from "../ui/use-wake-lock";
import { buildMedley } from "./build-medley";
import {
  canJoin,
  type Draft,
  draftOf,
  EMPTY,
  type Known,
  keepDraft,
  missing,
  NEW,
  reopened,
  titleOf,
  withSongs,
} from "./draft";
import { OrderBar, OrderCard } from "./order-card";
import { SongCard } from "./song-card";

const SETLIST = "repertorio/";
const DESK = { draftOf, keepDraft };

interface MedleyScreenProps {
  /** `nuevo`, o el que ya se había armado. */
  id: string;
  /** El repertorio en el que va. */
  from: string;
}

/** Armar un medley: se tocan las partes de cada canción, en el orden en que van. */
export function MedleyScreen({ id, from }: MedleyScreenProps) {
  const songs = useAllSongs();
  if (!songs) return null;
  const loaded = songs.find((song) => song.id === id);
  if (id !== NEW && !loaded?.medley) return <NoSong />;
  return <Join loaded={loaded} songs={songs} from={from} />;
}

interface JoinProps {
  loaded: Recording | undefined;
  songs: readonly Recording[];
  from: string;
}

function Join({ loaded, songs, from }: JoinProps) {
  const id = loaded?.id ?? NEW;
  const setlist = !loaded && from.startsWith(SETLIST) ? from.slice(SETLIST.length) : "";
  const { draft, left, latest, change, discard, forget } = useDraft(
    id,
    DESK,
    () => (loaded && reopened(loaded)) ?? EMPTY,
  );
  const known: Known = useMemo(() => new Map(songs.map((song) => [song.id, song])), [songs]);
  const { state, start, cancel } = useBuilder(setlist, buildMedley);
  const busy = state.step === "building";
  useWakeLock(busy);
  const { leave, back } = useStayPut(busy);
  /** Se lo escucha y se lo ajusta, y de ahí se vuelve al repertorio. */
  const review = (song: string) => `#ajustar/${song}${from && `/${from}`}`;

  const ready = state.step === "done" ? state.song.id : undefined;
  // biome-ignore lint/correctness/useExhaustiveDependencies: se sale una sola vez, cuando está listo.
  useEffect(() => {
    if (!ready) return;
    forget();
    // Al que ya existía se entró desde ahí mismo.
    if (loaded) back(review(ready));
    else leave(review(ready));
  }, [ready]);
  if (ready || !draft) return null;

  const link = loaded ? (
    <BackLink href={review(id)}>Volver</BackLink>
  ) : (
    <BackLink href={from ? `#${from}` : "#cargar"}>{from ? "Repertorio" : "Cargar"}</BackLink>
  );
  if (state.step === "building") {
    return (
      <Working
        title={titleOf(draft)}
        doing={state.stage?.doing ?? "Preparando las canciones"}
        tracks={state.tracks}
        part={state.stage?.part ?? 0}
        onCancel={cancel}
        back={link}
      />
    );
  }
  const build = () => {
    // En un iPhone, tocar un botón no termina lo que se está escribiendo.
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    const { current } = latest;
    if (current) start({ title: titleOf(current), medley: current }, loaded);
  };
  return (
    <Edit
      draft={draft}
      change={change}
      known={known}
      built={loaded !== undefined}
      left={left}
      problem={state.step === "writing" ? state.problem : undefined}
      onBuild={build}
      onDiscard={discard}
      back={link}
    />
  );
}

interface EditProps {
  draft: Draft;
  change: Change<Draft>;
  known: Known;
  /** Ya se había armado: ahora se lo cambia. */
  built: boolean;
  /** Quedó sin armar de otra vez. */
  left: boolean;
  /** Por qué no se pudo armar. */
  problem: string | undefined;
  onBuild: () => void;
  onDiscard: () => void;
  back: ReactNode;
}

function Edit(props: EditProps) {
  const { draft, change, known, built, left, problem, onBuild, onDiscard, back } = props;
  const [notation] = useState(savedNotation);
  /** De cuáles se elige. No cambia hasta que se cierra: las que se suman se irían de la lista mientras se va. */
  const [picking, setPicking] = useState<ReadonlyMap<string, About> | null>(null);
  const offered = useMemo(() => {
    const songs = [...known.values()].filter(canJoin);
    const own = new Set(songs.map((song) => song.id));
    return new Map([...everySong(songs)].filter(([id]) => own.has(id)));
  }, [known]);
  const { songs, pieces } = draft;
  const lacks = missing(draft, known);
  const pick = () => {
    const own = new Set(songs.map((song) => song.id));
    setPicking(new Map([...offered].filter(([id]) => !own.has(id))));
  };
  const picker = picking && (
    <PickSheet
      songs={picking}
      used={new Set()}
      notation={notation}
      onPick={(ids) => change((now) => withSongs(now, ids, known))}
      onClose={() => setPicking(null)}
    />
  );

  const empty = (
    <Page back={back} place="elegir">
      <Title>Medley</Title>
      <p className="max-w-prose text-lg leading-snug text-soft">
        Partes de dos o más canciones, una atrás de la otra, unidas en una sola.
      </p>
      <div className={`grid gap-4 justify-items-start ${PANEL}`}>
        <p className="text-lg leading-snug text-soft">
          {offered.size > 1
            ? "Elegí las canciones. Después tocás las partes de cada una, en el orden en que van."
            : "Hacen falta dos canciones con sus pistas en este equipo. Cargalas primero."}
        </p>
        {offered.size > 1 && (
          <Button icon={ListPlus} main aria-haspopup="dialog" onClick={pick}>
            Elegir canciones
          </Button>
        )}
      </div>
    </Page>
  );
  const edited = (
    <Page
      wide
      back={back}
      action={
        <Button
          main
          disabled={lacks !== ""}
          onClick={onBuild}
          className="min-h-12! rounded-xl! py-2!"
        >
          {built ? "Volver a armarlo" : "Armar el medley"}
        </Button>
      }
    >
      <header>
        <Field
          // Sin un nombre propio, va cambiando con las canciones.
          key={draft.title || titleOf(draft)}
          label="Nombre del medley"
          value={titleOf(draft)}
          placeholder="Nombre del medley"
          longest={LONGEST_MEDLEY_TITLE}
          grows
          onDone={(title) => change((now) => ({ ...now, title }))}
          className="text-3xl leading-tight font-bold tracking-[-0.03em] sm:text-4xl"
        />
      </header>
      {problem && (
        <p role="alert" data-tone="no" className="text-lg leading-snug text-bright">
          {problem}
        </p>
      )}
      {/* Está siempre: si apareciera y se fuera, las partes se correrían justo al tocarlas. */}
      <p role="status" data-tone={lacks ? "careful" : undefined} className="min-h-11 leading-snug">
        {lacks ? (
          <span className="text-bright">{lacks}</span>
        ) : (
          <span className="text-soft">
            Ya se puede armar. Cada parte entra justo donde termina la de antes.
          </span>
        )}
      </p>
      <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:gap-5">
        <div className="flex min-w-0 flex-col gap-4 lg:flex-1 lg:gap-5">
          {songs.map((song, index) => (
            <SongCard
              key={song.id}
              draft={draft}
              which={index}
              change={change}
              known={known}
              notation={notation}
            />
          ))}
          {[...offered.keys()].some((id) => !songs.some((song) => song.id === id)) && (
            <Button
              icon={ListPlus}
              aria-haspopup="dialog"
              disabled={songs.length >= MOST_SONGS}
              onClick={pick}
            >
              Agregar otra canción
            </Button>
          )}
          <OrderBar draft={draft} known={known} />
        </div>
        <div className="flex min-w-0 flex-col gap-4 lg:sticky lg:top-20 lg:flex-1 lg:gap-5">
          <OrderCard draft={draft} change={change} known={known} />
        </div>
      </div>
      {(left || !built || pieces.length > 0) && (
        <button
          type="button"
          data-tone="no"
          onClick={onDiscard}
          className="inline-flex min-h-11 items-center gap-2.5 self-center px-4 font-semibold text-bright"
        >
          <Trash2 aria-hidden className="size-5" />
          {built ? "Dejarlo como estaba" : "Empezar de nuevo"}
        </button>
      )}
    </Page>
  );
  // El panel va afuera: al sumar la primera canción cambia la pantalla, y él sigue siendo el mismo.
  return (
    <>
      {songs.length > 0 ? edited : empty}
      {picker}
    </>
  );
}
