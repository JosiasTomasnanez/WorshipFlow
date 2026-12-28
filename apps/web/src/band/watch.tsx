import { SlidersHorizontal } from "lucide-react";
import { type ReactNode, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { Chart, Peek } from "../live/chart";
import { Counter } from "../live/counter";
import { EndlessPanel } from "../live/endless-panel";
import { HintStrip } from "../live/hint";
import { callFor, keyFor, songFor } from "../live/keys";
import { type Around, comingIn, type Lineup } from "../live/lineup";
import { ListSheet } from "../live/list-sheet";
import { isHushed } from "../live/mix";
import { Mixer } from "../live/mixer";
import { NextUp } from "../live/next-up";
import { DEEDS } from "../live/pedals";
import { SongMap } from "../live/song-map";
import { REMOTE_PANELS, TopBar } from "../live/top-bar";
import { useNotes } from "../live/use-notes";
import { turn as turnOf } from "../song/arrangement";
import { type Notation, savedNotation, saveNotation } from "../song/chords";
import type { Section, Song } from "../song/demo";
import { raised } from "../song/key";
import { noted, savedNotes } from "../song/notes";
import { dressed, type Reading, savedReading, saveReading } from "../song/reading";
import { toneOf } from "../song/tone";
import { BackLink } from "../ui/back-link";
import { Page, Title } from "../ui/page";
import { Segments } from "../ui/segments";
import { Tabs } from "../ui/tabs";
import { useSteadyButtons } from "../ui/touch-button";
import { useFrame } from "../ui/use-frame";
import { useFreeKeys } from "../ui/use-free-keys";
import { capoFor, fingered, hasChords, keepCapo } from "./capo";
import type { Follower, Link } from "./follower";
import { OwnSheet } from "./own-sheet";
import { keepScreen, Projection, type Screen, savedScreen } from "./projection";
import { Remote } from "./remote";
import type { Turn } from "./wire";

/** Lo que se abre tocando el título o el estado: el repertorio, o lo que es de quien mira. */
type Shown = "list" | "own";
/** Quien maneja puede tener a la vista la mezcla. */
type Panel = (typeof REMOTE_PANELS)[number]["id"];

interface WatchProps {
  follower: Follower;
  /** Adentro de la app, cómo se vuelve. En el navegador no hay adónde. */
  onLeave?: () => void;
}

/** Lo que hay en el equipo que dirige, por donde va. */
export function Watch({ follower, onLeave }: WatchProps) {
  useSyncExternalStore(follower.subscribe, follower.version);
  useFreeKeys();
  useSteadyButtons();
  useEffect(() => {
    // Con el celu bloqueado la conexión se corta, y recién se entera un rato después de desbloquearlo.
    const back = () => document.visibilityState === "visible" && follower.hurry();
    document.addEventListener("visibilitychange", back);
    addEventListener("online", back);
    return () => {
      document.removeEventListener("visibilitychange", back);
      removeEventListener("online", back);
    };
  }, [follower]);
  const [notation, setNotation] = useState<Notation>(savedNotation);
  const [reading, setReading] = useState(savedReading);
  const [shown, show] = useState<Shown | null>(null);
  const [screen, setScreen] = useState<Screen>(savedScreen);
  const { song, turn, lineup, link } = follower;
  // Al pasar de canción queda en la que estaba: quien está en el sonido no la tiene que buscar de nuevo.
  const [chosen, setPanel] = useState<Panel>("chart");
  const panel = follower.you.may ? chosen : "chart";
  const mixing = panel === "mix" && screen === "band";
  useEffect(() => {
    follower.mix.watch(mixing);
    return () => follower.mix.watch(false);
  }, [follower, mixing]);
  const changeNotation = (next: Notation) => {
    setNotation(next);
    saveNotation(next);
  };
  const changeReading = (next: Reading) => {
    setReading(next);
    saveReading(next);
  };
  const changeScreen = (next: Screen) => {
    setScreen(next);
    keepScreen(next);
    show(null);
  };
  if (screen !== "band") {
    return (
      <>
        <Projection
          // Con otras cosas alrededor, la letra se mide de nuevo.
          key={screen}
          follower={follower}
          choir={screen === "choir"}
          onOptions={() => show("own")}
        />
        {shown === "own" && (
          <OwnSheet
            follower={follower}
            tabs={null}
            screen={screen}
            onScreen={changeScreen}
            notation={notation}
            onNotation={changeNotation}
            reading={reading}
            onReading={changeReading}
            capo={null}
            notes={null}
            onLeave={onLeave}
            onClose={() => show(null)}
          />
        )}
      </>
    );
  }
  if (!song || !turn) return <Empty link={link} onLeave={onLeave} />;
  return (
    <Followed
      // Es otra pantalla: de la canción anterior no puede quedar nada.
      key={turn.song}
      follower={follower}
      song={song}
      turn={turn}
      lineup={lineup}
      notation={notation}
      onNotation={changeNotation}
      reading={reading}
      onReading={changeReading}
      onScreen={changeScreen}
      panel={panel}
      onPanel={setPanel}
      shown={shown}
      show={show}
      onLeave={onLeave}
    />
  );
}

interface FollowedProps {
  follower: Follower;
  onLeave: (() => void) | undefined;
  song: Song;
  turn: Turn;
  lineup: Lineup | null;
  notation: Notation;
  onNotation: (notation: Notation) => void;
  reading: Reading;
  onReading: (reading: Reading) => void;
  onScreen: (screen: Screen) => void;
  panel: Panel;
  onPanel: (panel: Panel) => void;
  shown: Shown | null;
  show: (what: Shown | null) => void;
}

function Followed(props: FollowedProps) {
  const { follower, song: real, turn, lineup, notation, onNotation, onScreen, shown, show } = props;
  const { panel, onPanel, onLeave, reading, onReading } = props;
  const { may } = follower.you;
  const mix = follower.mix.of(turn.song);
  const [fret, setFret] = useState(() => capoFor(real));
  const { shown: shownSong, notes, onNotes } = useNotes(real);
  /** Como la quiere leer: con cejilla, sin acordes, en números. */
  const song = useMemo(
    () => dressed(fingered(shownSong, fret), reading, notation, raised(real.key, -fret)),
    [shownSong, real, fret, reading, notation],
  );
  const [view, setView] = useState(() => follower.view());
  useFrame(() => {
    // Entre que llega otra canción y se la dibuja, lo que se sabe ya es de la otra.
    if (follower.song !== real) return;
    const next = follower.view();
    if (JSON.stringify(next) !== JSON.stringify(view)) setView(next);
  });

  const coming = useMemo(() => {
    const next = lineup && comingIn(lineup, turn);
    if (!next) return next;
    const own = capoFor(next.song);
    const key = raised(next.song.key, -own);
    const annotated = noted(next.song, savedNotes(next.song.id));
    return { ...next, song: dressed(fingered(annotated, own), reading, notation, key) };
  }, [lineup, turn, reading, notation]);
  const around: Around | null = lineup
    ? { lineup, program: follower.list, coming, onList: () => show("list") }
    : null;
  useRemoteKeys(may && turn.ready && !shown, follower, lineup !== null);

  const section = song.sections[view.section] as Section;
  const place = turn.ready && view.mode !== "waiting" && view.mode !== "padOnly";
  const position = () => follower.position();
  const note = lineup?.rows[turn.at]?.moment && lineup.rows[turn.at]?.note;
  const tabs = lineup && (
    <Segments<Shown>
      label="Qué se ve"
      options={[
        { value: "list", name: "Repertorio" },
        { value: "own", name: "Mi pantalla" },
      ]}
      value={shown ?? "list"}
      onChange={show}
    />
  );
  return (
    <main data-tone={toneOf(section)} className="h-full bg-ground text-ink select-none">
      <div
        data-panel={panel}
        data-bare={!may || undefined}
        className="live screen-pad mx-auto h-full max-w-6xl desk:max-w-[100rem]"
      >
        <TopBar
          song={song}
          notation={notation}
          seconds={view.seconds}
          order={[fret > 0 && `cejilla ${fret}`, turn.order].filter(Boolean).join(" · ")}
          place={lineup ? { at: turn.at + 1, of: lineup.rows.length } : undefined}
          home={onLeave !== undefined}
          onLeave={onLeave}
          leaving="Salir de la banda"
          onDetails={() => show(lineup ? "list" : "own")}
        >
          <State link={follower.link} brief={may} onTap={() => show("own")} />
          {may && (
            <Tabs<Panel>
              label="Vistas"
              tabs={REMOTE_PANELS.map((tab) => ({
                ...tab,
                alert: tab.id === "mix" && mix !== null && isHushed(mix) && "hay algo callado",
              }))}
              value={panel}
              onChange={onPanel}
            />
          )}
        </TopBar>
        <SongMap
          label="Partes de la canción"
          song={song}
          view={view}
          position={position}
          onPick={may && turn.ready ? (index) => follower.hands.goTo(index) : undefined}
        />
        <section className="flex min-h-0 min-w-0 flex-col overflow-hidden rounded-[1.125rem] bg-deep inset-ring inset-ring-line [grid-area:panel]">
          <Counter
            view={view}
            section={section}
            turn={turnOf(song.sections, view.section)}
            beatsPerBar={song.beatsPerBar}
          />
          {panel === "mix" && mix && (
            <Mixer
              section={section}
              mix={mix}
              onChange={(next) => follower.mix.set(next)}
              stage={follower.mix}
              unreadable={view.unreadable}
              remedy="Se arregla en el equipo que dirige."
            />
          )}
          {panel === "mix" ? null : section.endless ? (
            <EndlessPanel
              song={song}
              view={view}
              coming={coming}
              note={note}
              notation={notation}
              watching
            />
          ) : (
            <>
              <HintStrip {...section} />
              <Chart
                key={section.start}
                section={section}
                notation={notation}
                line={place ? view.line : undefined}
                bar={place ? view.bar : undefined}
                position={position}
              />
              <Peek song={song} view={view} coming={coming} notation={notation} />
            </>
          )}
        </section>
        {panel === "chart" && (
          <NextUp song={song} view={view} coming={coming} notation={notation} />
        )}
        {may && <Remote follower={follower} song={song} view={view} turn={turn} around={around} />}
      </div>
      {shown === "list" && lineup && (
        <ListSheet
          lineup={lineup}
          program={follower.list}
          coming={coming}
          notation={notation}
          tabs={tabs}
          watching={!may}
          onClose={() => show(null)}
        />
      )}
      {shown === "own" && (
        <OwnSheet
          follower={follower}
          tabs={tabs}
          screen="band"
          onScreen={onScreen}
          notation={notation}
          onNotation={onNotation}
          reading={reading}
          onReading={onReading}
          capo={
            real.key && hasChords(real)
              ? {
                  ...{ fret, key: real.key, shape: raised(real.key, -fret) },
                  onChange(next) {
                    setFret(next);
                    keepCapo(real, next);
                  },
                }
              : null
          }
          notes={{ song: real, notes, onNotes }}
          onLeave={onLeave}
          onClose={() => show(null)}
        />
      )}
    </main>
  );
}

/** Con el teclado o el pedal, como en el equipo que dirige. */
function useRemoteKeys(active: boolean, follower: Follower, listed: boolean) {
  useEffect(() => {
    if (!active) return;
    const onKey = (event: KeyboardEvent) => {
      const key = keyFor(event);
      if (!key || event.repeat) return;
      const to = listed ? songFor(key, event.shiftKey, follower.list) : undefined;
      const call = to === undefined ? callFor(key) : null;
      const hands = call && DEEDS[call.deed].hands;
      if (typeof to !== "number" && !hands) return;
      event.preventDefault();
      if (typeof to === "number") follower.list.goTo(to);
      else hands?.(follower.hands);
    };
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  }, [active, follower, listed]);
}

/** Si lo que se ve es lo que está pasando. Los dos textos ocupan lo mismo: al cortarse no se corre nada. */
function State({ link, brief, onTap }: { link: Link; brief: boolean; onTap: () => void }) {
  const on = link === "in";
  return (
    <div
      data-tone={on ? "ready" : "careful"}
      className={`relative flex h-12 shrink-0 items-center gap-2.5 rounded-[0.875rem] px-3 text-[0.8125rem] leading-tight font-semibold inset-ring flat:h-9 flat:justify-center tight:h-11 desk:px-4 desk:text-base ${brief ? "flat:w-auto" : "flat:w-full"} ${on ? "bg-deep text-ink inset-ring-line" : "bg-bright/16 text-bright inset-ring-bright"}`}
    >
      <span aria-hidden className="size-2.5 shrink-0 rounded-full bg-bright" />
      {/* Quien maneja tiene al lado las vistas, y abajo le dice por qué no puede tocar nada. */}
      <p
        role="status"
        className={`grid *:[grid-area:1/1] ${brief ? "sr-only desk:not-sr-only" : ""}`}
      >
        <span className={`self-center ${on ? "" : "invisible"}`}>En vivo</span>
        <span
          className={`max-w-min self-center flat:max-w-none desk:max-w-none ${on ? "invisible" : ""}`}
        >
          Sin conexión
        </span>
      </p>
      <button
        type="button"
        aria-label="Mi pantalla"
        aria-haspopup="dialog"
        onClick={onTap}
        // Se abre tocando en cualquier lado del recuadro.
        className="shrink-0 text-soft after:absolute after:inset-0 after:rounded-[inherit]"
      >
        <SlidersHorizontal aria-hidden className="size-4.5" />
      </button>
    </div>
  );
}

/** Cuánto se espera antes de decir que algo anda mal, en milisegundos. */
const PATIENCE = 4000;

/** Todavía no hay nada para mostrar. */
function Empty({ link, onLeave }: { link: Link; onLeave: (() => void) | undefined }) {
  const [waited, setWaited] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setWaited(true), PATIENCE);
    return () => clearTimeout(timer);
  }, []);
  if (link === "in") {
    return (
      <Notice title="Ya estás adentro" onLeave={onLeave}>
        En el equipo que dirige todavía no hay una canción abierta. Cuando la abran, aparece acá
        sola.
      </Notice>
    );
  }
  if (link === "joining" && !waited) {
    return (
      <Notice title="Entrando…" onLeave={onLeave}>
        Es un momento.
      </Notice>
    );
  }
  return (
    <Notice title="No encuentro al equipo que dirige" careful onLeave={onLeave}>
      Fijate que los dos estén en el mismo wifi, y que siga compartiendo. Esto vuelve a probar solo.
    </Notice>
  );
}

interface NoticeProps {
  title: string;
  careful?: boolean;
  onLeave: (() => void) | undefined;
  children: ReactNode;
}

const Notice = ({ title, careful = false, onLeave, children }: NoticeProps) => (
  <Page
    back={onLeave ? <BackLink href="#banda">Banda conectada</BackLink> : null}
    tone={careful ? "careful" : "ready"}
  >
    <div role="status" className="my-auto space-y-4">
      <Title>{title}</Title>
      <p className="max-w-prose text-lg text-soft text-pretty">{children}</p>
    </div>
  </Page>
);
