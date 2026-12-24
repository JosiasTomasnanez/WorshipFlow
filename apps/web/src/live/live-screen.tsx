import { useEffect, useMemo, useState } from "react";
import type { Status } from "../audio/protocol";
import { type Arrangement, arrange, sameArrangement, turn } from "../song/arrangement";
import { type Notation, savedNotation, saveNotation } from "../song/chords";
import type { Section, Song } from "../song/demo";
import { Button } from "../ui/button";
import { Guard } from "../ui/guard";
import { useSteadyButtons } from "../ui/touch-button";
import { useFrame } from "../ui/use-frame";
import { useFreeKeys } from "../ui/use-free-keys";
import { useStayPut } from "../ui/use-stay-put";
import { useWakeLock } from "../ui/use-wake-lock";
import { Arranger, type SaveArrangement } from "./arranger";
import { Chart, Peek } from "./chart";
import { Controls } from "./controls";
import { Counter } from "./counter";
import { EndlessPanel } from "./endless-panel";
import { keyFor, shortcutFor } from "./keys";
import { look, QUIET, type View } from "./look";
import { isHushed, nudgeClick, resetLevels } from "./mix";
import { Mixer } from "./mixer";
import { NextUp } from "./next-up";
import type { LoadDeck } from "./opened";
import { Pads } from "./pads";
import { SongMap } from "./song-map";
import { SongSheet } from "./song-sheet";
import type { Stage } from "./stage";
import { type Panel, TopBar } from "./top-bar";
import { useStage } from "./use-stage";

const STILL: Status = {
  phase: "stopped",
  position: 0,
  entry: 0,
  ready: false,
  pending: null,
  queued: null,
  looping: null,
  ending: false,
  lowered: false,
  dropouts: 0,
  time: 0,
};

/** Otra vez la misma tecla vuelve a la letra. */
const PANEL_KEYS: Record<string, Panel> = { m: "mix", p: "pads" };
/** Con mayúscula o sin ella, y también las del costado. */
const CLICK_KEYS: Record<string, 1 | -1> = { "+": 1, "=": 1, "-": -1 };

interface LiveScreenProps {
  /** La canción como se grabó. */
  song: Song;
  /** Cómo la armaron la última vez. */
  saved: Arrangement;
  save: SaveArrangement;
  load: LoadDeck;
  /** Cómo se arregla una pista que no se pudo leer. */
  remedy: string;
  note?: string;
  /** Es una pantalla más de la app, y se puede volver al inicio. */
  home?: boolean;
  /** Dónde se corrige la canción: el tempo, el tono, la letra. */
  adjust?: string;
  /** Se entró solo para armar las partes y el orden: al terminar, se vuelve a la pantalla de antes. */
  arrangeOnly?: boolean;
}

/** El modo pianista: se lee de lejos y se maneja con un toque, sin dejar de tocar. */
export function LiveScreen(props: LiveScreenProps) {
  const { song: recorded, saved, save, load, remedy, note, home = false } = props;
  const { adjust, arrangeOnly = false } = props;
  const [arrangement, setArrangement] = useState<Arrangement>(saved);
  const arranged = useMemo(() => arrange(recorded, arrangement), [recorded, arrangement]);
  const [arranging, setArranging] = useState(arrangeOnly);
  /** Mientras se la arma, la versión que se está escuchando. */
  const [trial, setTrial] = useState<Song | null>(null);
  const song = trial ?? arranged;
  const { stage, loading, problem, open, ...own } = useStage(song, load);
  const { mix, setMix, click, setClick, padPlan, setPadPlan } = own;
  const [seen, setSeen] = useState<{ song: Song; view: View } | null>(null);
  // Lo último que se vio de otra versión no sirve para esta.
  const view = useMemo(
    () => (seen?.song === song ? seen.view : look(song, STILL, 0, QUIET)),
    [seen, song],
  );
  const [panel, setPanel] = useState<Panel>("chart");
  const [details, setDetails] = useState(false);
  const [notation, setNotation] = useState<Notation>(savedNotation);
  const stopped = view.mode === "waiting" || view.mode === "paused";
  const quiet = !loading && (stopped || view.mode === "padOnly") && !view.ending;
  const sounding = !view.asleep && (view.ending || !(stopped || view.mode === "padOnly"));
  const place = stage && view.mode !== "waiting" && view.mode !== "padOnly";

  useFrame(() => {
    const next = stage?.view();
    if (next && JSON.stringify(next) !== JSON.stringify(view)) setSeen({ song, view: next });
  });
  useWakeLock(stage !== null || loading !== null);
  const { leave, back: goBack } = useStayPut(home && (arranging || view.mode !== "waiting"));
  useFreeKeys();
  useSteadyButtons();
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const key = keyFor(event);
      const shortcut = key && shortcutFor(key);
      const other = key && PANEL_KEYS[key];
      const louder = key && CLICK_KEYS[key];
      // Con la ayuda abierta las flechas la deslizan, salvo que haya música que manejar.
      if (!stage || arranging || (details && !sounding) || !(shortcut || other || louder)) return;
      event.preventDefault();
      // El volumen puede seguir subiendo con la tecla apretada.
      if (louder) return setMix(nudgeClick(mix, louder));
      // Con el sonido frenado por el equipo, la primera tecla solo lo trae de vuelta.
      if (event.repeat || view.asleep) return;
      if (shortcut) shortcut.action(stage);
      else if (other && !details) setPanel((now) => (now === other ? "chart" : other));
    };
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  }, [stage, details, arranging, sounding, view.asleep, mix, setMix]);
  const back = () => {
    if (arrangeOnly) return goBack(adjust);
    setArranging(false);
    setTrial(null);
  };

  const section = song.sections[view.section] as Section;
  return (
    <main data-tone={section.kind} className="h-full bg-ground text-ink select-none">
      <Guard
        fallback={(again) => (
          <Unseen
            stage={sounding ? stage : null}
            again={() => {
              back();
              setDetails(false);
              setPanel("chart");
              again();
            }}
          />
        )}
      >
        <div
          data-panel={arranging ? "arranger" : panel}
          data-closed={!(stage || arranging) || undefined}
          className="live screen-pad mx-auto h-full max-w-6xl desk:max-w-[100rem]"
        >
          {arranging ? (
            <Arranger
              song={recorded}
              saved={arrangement}
              save={save}
              first={arrangeOnly ? "parts" : "order"}
              notation={notation}
              stage={stage}
              view={view}
              loading={loading}
              problem={problem}
              onTry={(version) => {
                setTrial(version);
                open();
              }}
              onCancel={back}
              onDone={(next) => {
                // Si quedó igual no hace falta abrirla de nuevo.
                if (!sameArrangement(next, arrangement)) setArrangement(next);
                back();
              }}
            />
          ) : (
            <>
              <TopBar
                song={song}
                notation={notation}
                seconds={view.seconds}
                note={note}
                home={home}
                onLeave={stopped ? () => leave() : undefined}
                panel={panel}
                onPanel={setPanel}
                mixAlert={
                  view.unreadable.length > 0
                    ? "hay una pista que no se pudo leer"
                    : isHushed(mix) && "hay algo callado"
                }
                padded={view.pad !== null}
                onDetails={() => setDetails(true)}
              />
              <SongMap
                label="Partes de la canción"
                song={song}
                view={view}
                {...(stage && {
                  position: () => stage.position(),
                  onPick: (index: number) => stage.goTo(index),
                })}
              />

              <section className="flex min-h-0 min-w-0 flex-col overflow-hidden rounded-[1.125rem] bg-deep inset-ring inset-ring-line [grid-area:panel]">
                <Counter
                  view={view}
                  section={section}
                  turn={turn(song.sections, view.section)}
                  beatsPerBar={song.beatsPerBar}
                  mix={mix}
                  onMix={setMix}
                />
                {panel === "chart" && section.endless && (
                  <EndlessPanel song={song} view={view} notation={notation} />
                )}
                {panel === "chart" && !section.endless && (
                  <>
                    <Chart
                      key={section.start}
                      section={section}
                      notation={notation}
                      line={place ? view.line : undefined}
                      bar={place ? view.bar : undefined}
                      position={() => stage?.position() ?? 0}
                    />
                    <Peek song={song} view={view} />
                  </>
                )}
                {panel === "mix" && (
                  <Mixer
                    mix={mix}
                    onChange={setMix}
                    stage={stage}
                    unreadable={view.unreadable}
                    remedy={remedy}
                  />
                )}
                {panel === "pads" && (
                  <Pads
                    song={song}
                    view={view}
                    stage={stage}
                    notation={notation}
                    mix={mix}
                    onMix={setMix}
                  />
                )}
              </section>

              {panel === "chart" && <NextUp song={song} view={view} notation={notation} />}
              <Controls
                song={song}
                view={view}
                stage={stage}
                loading={loading}
                problem={problem}
                open={open}
                mix={mix}
                onMix={setMix}
                onArrange={() => setArranging(true)}
              />
            </>
          )}
        </div>
        {details && (
          <SongSheet
            song={song}
            arranged={song !== recorded}
            quiet={quiet}
            onArrange={() => setArranging(true)}
            onAdjust={adjust ? () => leave(adjust) : undefined}
            click={click}
            onClickChange={setClick}
            padPlan={padPlan}
            onPadPlan={setPadPlan}
            loaded={stage !== null}
            notation={notation}
            onNotation={(next) => {
              setNotation(next);
              saveNotation(next);
            }}
            onReset={() => setMix(resetLevels(mix, song))}
            onClose={() => setDetails(false)}
          />
        )}
      </Guard>
    </main>
  );
}

/** No se pudo dibujar algo. La música no depende de la pantalla, así que sigue. */
function Unseen({ stage, again }: { stage: Stage | null; again: () => void }) {
  return (
    <div className="screen-pad mx-auto grid h-full max-w-md content-center gap-4">
      <h1 className="text-3xl font-bold tracking-tight">Falló la pantalla</h1>
      <p className="text-lg text-soft">
        {stage
          ? "La música sigue, y también el teclado y el pedal."
          : "Lo que tenías guardado sigue ahí."}
      </p>
      <Button main onClick={again}>
        Volver a mostrarla
      </Button>
      {stage && <Button onClick={() => stage.finish()}>Terminar de a poco</Button>}
    </div>
  );
}
