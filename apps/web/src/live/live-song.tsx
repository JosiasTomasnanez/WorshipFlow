import { useEffect, useMemo, useRef, useState } from "react";
import { leader } from "../band/leader";
import type { Own, Relief, Row } from "../band/relief";
import { ReliefControls } from "../band/relief-controls";
import { ReliefPanel } from "../band/relief-panel";
import { ShareSheet } from "../band/share-panel";
import { formsOf } from "../home/glance";
import { OrderSheet } from "../setlist/order-sheet";
import { turn } from "../song/arrangement";
import type { Arrangements } from "../song/arrangements";
import type { Section, Song } from "../song/demo";
import type { Manner } from "../song/manner";
import { momentText } from "../song/moment";
import { noted, savedNotes } from "../song/notes";
import { dressed } from "../song/reading";
import { toneOf } from "../song/tone";
import { Button } from "../ui/button";
import { Guard } from "../ui/guard";
import { MannerSheet } from "../ui/manner-sheet";
import { useFrame } from "../ui/use-frame";
import { Arranger, type Tab } from "./arranger";
import { Chart, Peek } from "./chart";
import { Controls } from "./controls";
import { Counter } from "./counter";
import { CutNotice } from "./cut-notice";
import { DetailTabs, useWishes } from "./detail-tabs";
import { EndlessPanel } from "./endless-panel";
import { HintStrip } from "./hint";
import { callFor, songFor } from "./keys";
import { type Around, comingIn, type Lineup } from "./lineup";
import { look, QUIET, STILL, type View } from "./look";
import { isHushed, nudgeClick, resetLevels } from "./mix";
import { Mixer } from "./mixer";
import { NextUp } from "./next-up";
import { Pads } from "./pads";
import { DEEDS } from "./pedals";
import type { Playable } from "./playable";
import type { Program } from "./program";
import { rehearsalMix } from "./rehearsal-mix";
import { type Rehearsal, RehearsalPanel } from "./rehearsal-panel";
import { SongMap } from "./song-map";
import { SongSheet } from "./song-sheet";
import { PAUSE_FADE, type Stage } from "./stage";
import { type Panel, PanelTabs, TopBar } from "./top-bar";
import type { Desk } from "./use-desk";
import { useNotes } from "./use-notes";
import { type Occasion, useOrders } from "./use-orders";
import { type OnPress, useOwnMidi, usePresses } from "./use-presses";
import { placeAmong, useSignals } from "./use-signals";
import { useStage } from "./use-stage";

/** Otra vez la misma tecla vuelve a la letra. */
const PANEL_KEYS: Record<string, Panel> = { m: "mix", p: "pads" };
/** Con mayúscula o sin ella, y también las del costado. */
const CLICK_KEYS: Record<string, 1 | -1> = { "+": 1, "=": 1, "-": -1 };

interface LiveSongProps extends Playable {
  program: Program;
  desk: Desk;
  /** El repertorio del que es parte. */
  lineup?: Lineup;
  /** Los órdenes quedaron así, y la canción va en ese. */
  onOrders: (all: Arrangements, which: string | undefined) => void | Promise<void>;
  /** El repertorio en el que va, para armar un orden que valga solo ahí. */
  setlist?: Occasion | undefined;
  /** Eligieron otro tono o tempo. Sin esto no se puede. */
  onManner?: ((manner: Manner) => void) | undefined;
  /** En un repertorio, cómo va siempre esta canción. */
  usual?: Manner | undefined;
  /** Es una pantalla más de la app, y se puede volver al inicio. */
  home: boolean;
  /** Se entró solo para armar las partes y el orden. Al terminar se vuelve a la pantalla de antes. */
  only?: Only | undefined;
  /** Es para ensayarla: tiene su propia mezcla, y nada de lo que se mueva queda para cuando se toca. */
  rehearsal?: Rehearsal | undefined;
  /** Dónde se la ensaya. */
  rehearse?: string | undefined;
}

export interface Only {
  /** Por dónde se empieza. */
  first: Tab;
  /** Si no hay una pantalla de antes, a cuál se va. */
  back: string;
}

/** La canción que está en escena: se lee de lejos y se maneja con un toque, sin dejar de tocar. */
export function LiveSong(props: LiveSongProps) {
  const { song: whole, saved, which, save, load, remedy, adjust, program, desk } = props;
  const { recorded, manner, usual, onManner } = props;
  const { lineup, onOrders, setlist, home, only, rehearsal, rehearse } = props;
  const orders = useOrders({
    ...{ whole, saved, which, save, onOrders, setlist },
    only: only && (() => desk.back(only.back)),
  });
  const { song: settled, called, arranging } = orders;
  /** Eligiendo el tono y el tempo. */
  const [choosing, setChoosing] = useState(false);
  /** Mientras se la arma, la versión que se está escuchando. */
  const [trial, setTrial] = useState<Song | null>(null);
  const song = trial ?? settled;
  const among = lineup ? placeAmong(lineup.rows, program.at) : 1;
  const { stage, loading, problem, open, ...own } = useStage(song, load, {
    program,
    start: rehearsal && rehearsalMix,
    // Al ensayarla o armarla, las luces no se tienen que mover.
    hour: rehearsal || only ? undefined : (props.hour ?? among ?? undefined),
  });
  const { mix, mixNow, setMix, click, setClick, padPlan, setPadPlan } = own;
  // Si ya venía sonando, lo primero que se pinta es por dónde va.
  const [seen, setSeen] = useState<{ song: Song; view: View } | null>(() => {
    const view = program.opened(song)?.view;
    return view ? { song, view } : null;
  });
  // Lo último que se vio de otra versión no sirve para esta.
  const view = useMemo(
    () => (seen?.song === song ? seen.view : look(song, STILL, 0, QUIET)),
    [seen, song],
  );
  const { panel, setPanel, tab, setTab, hold, leave, notation, setNotation, reading } = desk;
  /** Sigue en silencio a otro equipo: lo que se ve es por dónde va ese, y acá no se maneja nada. */
  const { relief } = desk.backing;
  const theirs = relief?.view(song) ?? null;
  const stopped = relief !== null || view.mode === "waiting" || view.mode === "paused";
  const quiet = !relief && !loading && (stopped || view.mode === "padOnly") && !view.ending;
  const sounding = !view.asleep && (view.ending || !(stopped || view.mode === "padOnly"));
  const place = (stage || theirs) && view.mode !== "waiting" && view.mode !== "padOnly";
  const position = () => (theirs ? relief : stage)?.position() ?? 0;

  const row = lineup?.rows[program.at];
  const moment = row?.moment;
  const coming = lineup ? comingIn(lineup, program) : null;
  /** Lo mismo, como lo quiere leer quien toca: sin acordes, o en números. */
  const { shown, notes, onNotes } = useNotes(song);
  const read = useMemo(() => dressed(shown, reading, notation), [shown, reading, notation]);
  const comingSong = coming?.song;
  const comingRead = useMemo(
    () => comingSong && dressed(noted(comingSong, savedNotes(comingSong.id)), reading, notation),
    [comingSong, reading, notation],
  );
  const after = coming && { ...coming, song: comingRead ?? coming.song };
  const around: Around | null = lineup
    ? { lineup, program, coming, onList: () => setTab("list") }
    : null;

  useEffect(
    () =>
      leader?.host.show({
        ...{ song, order: called, lineup, program },
        mix: { now: mixNow, set: setMix },
      }),
    [song, called, lineup, program, mixNow, setMix],
  );
  useSignals(stage, rehearsal || relief ? null : { song, whole, place: among });
  useRelieving(relief, { song, stage }, lineup?.rows, program);
  useFrame(() => {
    const next = relief?.view(song) ?? stage?.view();
    if (next && JSON.stringify(next) !== JSON.stringify(view)) setSeen({ song, view: next });
  });
  // En un repertorio, también entre una canción y otra: salir cortaría el pad. Ensayando no hay nada que cuidar: se
  // sale cuando se quiere, también con «atrás».
  const busy =
    arranging !== null ||
    relief !== null ||
    (!rehearsal && (view.mode !== "waiting" || (around !== null && program.running)));
  useEffect(() => hold(busy), [hold, busy]);
  const exit =
    rehearsal &&
    (() => {
      stage?.quit();
      setTimeout(() => desk.back(rehearsal.back), stage ? PAUSE_FADE * 1000 : 0);
    });
  const onPress: OnPress = (press, event) => {
    if (arranging || relief) return;
    const shift = event?.shiftKey ?? false;
    const call = callFor(press);
    // Lo que eligieron ustedes va primero. Con mayúscula, una flecha sigue siendo la de las canciones.
    const own = call?.own && !shift ? call.deed : null;
    const { next, previous } = program;
    const turns = own === "nextSong" ? next : own === "previousSong" ? previous : undefined;
    const to = !lineup ? undefined : own ? turns : songFor(press, shift, program);
    const hands = stage && call && DEEDS[call.deed].hands;
    const other = stage && !own && PANEL_KEYS[press];
    const louder = stage && !own && CLICK_KEYS[press];
    if (!(typeof to === "number" || hands || own || other || louder)) return;
    // Con la ayuda abierta las flechas la deslizan, salvo que haya música que manejar.
    if (event && tab && !sounding) return;
    event?.preventDefault();
    // El volumen puede seguir subiendo con la tecla apretada.
    if (louder) return setMix(nudgeClick(mix, louder));
    // Con el sonido frenado por el equipo, la primera tecla solo lo trae de vuelta.
    if (event?.repeat || view.asleep) return;
    // Con mayúscula es de una canción a otra: si no hay, no hace otra cosa.
    if (to !== undefined && to !== null) program.goTo(to);
    else if (to === undefined && hands) hands(stage as Stage);
    else if (other && !tab && !(rehearsal && other === "pads"))
      setPanel((now) => (now === other ? "chart" : other));
  };
  usePresses(onPress);
  useOwnMidi();
  // A otro tempo es otra versión, que se abre desde el principio: que quede en la parte que ensayaban.
  const rehearsed = useRef<number | null>(null);
  useEffect(() => {
    if (!stage || rehearsed.current === null) return;
    stage.goTo(rehearsed.current);
    rehearsed.current = null;
  }, [stage]);
  const section = song.sections[view.section] as Section;
  const readSection = read.sections[view.section] as Section;
  const wishes = useWishes();
  const tabs = tab && (
    <>
      <DetailTabs
        listed={lineup !== undefined}
        moment={moment !== undefined}
        value={tab}
        onChange={setTab}
      />
      <CutNotice program={program} onDone={() => setTab(null)} />
    </>
  );
  return (
    <main data-tone={toneOf(section)} className="h-full bg-ground text-ink select-none">
      <Guard
        fallback={(again) => (
          <Unseen
            stage={sounding ? stage : null}
            again={() => {
              arranging?.onCancel();
              setTrial(null);
              setTab(null);
              setPanel("chart");
              again();
            }}
          />
        )}
      >
        <div
          data-panel={arranging ? "arranger" : panel}
          data-closed={!(stage || relief || arranging || (around && program.running)) || undefined}
          className="live screen-pad mx-auto h-full max-w-6xl desk:max-w-[100rem]"
        >
          {arranging ? (
            <Arranger
              {...arranging}
              song={whole}
              first={only?.first ?? "order"}
              notation={notation}
              stage={stage}
              view={view}
              loading={loading}
              problem={problem}
              onTry={(version) => {
                setTrial(version);
                open();
              }}
              onCancel={() => {
                setTrial(null);
                arranging.onCancel();
              }}
              onDone={(done, once) => {
                setTrial(null);
                arranging.onDone(done, once);
              }}
            />
          ) : (
            <>
              <TopBar
                song={song}
                notation={notation}
                seconds={view.seconds}
                order={rehearsal ? ["Ensayo", called].filter(Boolean).join(" · ") : called}
                place={lineup && { at: program.at + 1, of: lineup.rows.length }}
                home={home}
                onLeave={exit ?? (stopped ? () => leave() : undefined)}
                leaving={exit && "Salir del ensayo"}
                onDetails={() => setTab(lineup ? "list" : "song")}
                alert={
                  (wishes && "piden manejar") ||
                  (quiet && program.cuts.news !== null && "hubo cortes en el sonido")
                }
              >
                <PanelTabs
                  panel={panel}
                  onPanel={setPanel}
                  mixAlert={
                    view.unreadable.length > 0
                      ? "hay una pista que no se pudo leer"
                      : isHushed(mix) && "hay algo callado"
                  }
                  padded={view.pad !== null}
                  rehearsing={rehearsal !== undefined}
                />
              </TopBar>
              <SongMap
                label="Partes de la canción"
                song={song}
                view={view}
                {...((stage || theirs) && { position })}
                {...(stage && !relief && { onPick: (index: number) => stage.goTo(index) })}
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
                  <EndlessPanel
                    song={read}
                    view={view}
                    coming={after}
                    note={moment && row?.note}
                    notation={notation}
                  />
                )}
                {panel === "chart" && !section.endless && (
                  <>
                    <HintStrip {...readSection} />
                    <Chart
                      key={section.start}
                      section={readSection}
                      notation={notation}
                      line={place ? view.line : undefined}
                      bar={place ? view.bar : undefined}
                      position={position}
                    />
                    <Peek song={read} view={view} coming={after} notation={notation} />
                  </>
                )}
                {panel === "mix" && (
                  <Mixer
                    section={section}
                    mix={mix}
                    onChange={setMix}
                    stage={stage}
                    unreadable={view.unreadable}
                    remedy={remedy}
                  />
                )}
                {panel === "rehearsal" && rehearsal && exit && (
                  <RehearsalPanel
                    song={song}
                    rehearsal={{
                      ...rehearsal,
                      onPace: (pace) => {
                        rehearsed.current = view.section;
                        rehearsal.onPace(pace);
                      },
                    }}
                    mix={mix}
                    onMix={setMix}
                    quiet={quiet}
                    onExit={stage ? exit : undefined}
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
                    plan={padPlan}
                    onPlan={setPadPlan}
                  />
                )}
              </section>

              {panel === "chart" && (
                <NextUp song={read} view={view} coming={after} notation={notation} />
              )}
              {relief && <ReliefControls {...{ relief, theirs, stage, loading, problem, open }} />}
              {!relief && (
                <Controls
                  song={song}
                  view={view}
                  stage={stage}
                  loading={loading}
                  problem={problem}
                  open={open}
                  mix={mix}
                  onMix={setMix}
                  onArrange={() =>
                    orders.others.length > 0 ? orders.list(true) : orders.arrange(which)
                  }
                  around={around}
                  onRehearse={rehearse ? () => leave(rehearse) : undefined}
                  onExit={exit}
                />
              )}
            </>
          )}
        </div>
        {tab === "song" && (
          <SongSheet
            song={song}
            section={section}
            moment={moment && momentText(moment, notation)}
            tabs={tabs}
            listed={lineup !== undefined}
            order={called ?? song !== whole}
            quiet={quiet}
            notes={notes}
            onNotes={onNotes}
            onArrange={() => orders.arrange(which)}
            onOrder={() => {
              setTab(null);
              orders.list(true);
            }}
            manner={manner}
            onManner={
              onManner &&
              (() => {
                setTab(null);
                setChoosing(true);
              })
            }
            onAdjust={adjust ? () => leave(adjust) : undefined}
            click={click}
            onClickChange={setClick}
            onClickHear={() => stage?.hearClick()}
            mix={mix}
            onMix={setMix}
            voiceless={stage !== null && !stage.speaks}
            padPlan={padPlan}
            onPadPlan={setPadPlan}
            loaded={stage !== null}
            notation={notation}
            onNotation={setNotation}
            reading={reading}
            onReading={desk.setReading}
            onReset={() => setMix(rehearsal ? rehearsalMix(song) : resetLevels(mix, song))}
            onClose={() => setTab(null)}
          />
        )}
        {tab === "band" && leader && (
          <ShareSheet leader={leader} tabs={tabs} onClose={() => setTab(null)}>
            {!rehearsal && (
              <ReliefPanel
                {...desk.backing}
                busy={!relief && !(quiet || (stopped && !stage))}
                onDone={() => setTab(null)}
              />
            )}
          </ShareSheet>
        )}
        {orders.listed && (
          <OrderSheet
            detail={
              setlist ? "Vale solo en este repertorio." : "Vale hasta que salgas de la canción."
            }
            forms={formsOf(whole, saved)}
            value={which}
            setlist={setlist?.id}
            onChoose={orders.choose}
            onArrange={orders.arrange}
            onAdd={orders.add}
            onRename={orders.rename}
            onRemove={orders.remove}
            onClose={() => orders.list(false)}
          />
        )}
        {choosing && onManner && recorded && manner && (
          <MannerSheet
            detail={lineup ? "Solo en este repertorio." : "Queda así cada vez que la toquen."}
            recorded={recorded}
            value={manner}
            usual={usual}
            notation={notation}
            onDone={onManner}
            onClose={() => setChoosing(false)}
          />
        )}
      </Guard>
    </main>
  );
}

/** Lo que hace un equipo de respaldo mientras espera, también con otra app adelante. */
function useRelieving(
  relief: Relief | null,
  own: Own,
  rows: readonly Row[] | undefined,
  program: Program,
) {
  const tick = () => relief?.tick(own, rows ?? [{ id: own.song.id, song: own.song }], program);
  useFrame(tick);
  const latest = useRef(tick);
  latest.current = tick;
  useEffect(() => {
    if (!relief) return;
    const timer = setInterval(() => latest.current(), 250);
    return () => clearInterval(timer);
  }, [relief]);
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
