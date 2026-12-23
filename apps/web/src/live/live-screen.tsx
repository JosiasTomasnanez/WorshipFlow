import { useEffect, useMemo, useState } from "react";
import type { Status } from "../audio/protocol";
import {
  type Arrangement,
  arrange,
  sameArrangement,
  saveArrangement,
  savedArrangement,
  turn,
} from "../song/arrangement";
import type { Notation } from "../song/chords";
import type { Section, Song } from "../song/demo";
import { recall, remember } from "../ui/memory";
import { useFrame } from "../ui/use-frame";
import { useFreeKeys } from "../ui/use-free-keys";
import { useStayPut } from "../ui/use-stay-put";
import { useWakeLock } from "../ui/use-wake-lock";
import { Arranger } from "./arranger";
import { Chart } from "./chart";
import { Controls } from "./controls";
import { Counter } from "./counter";
import { shortcutFor } from "./keys";
import { look, QUIET, type View } from "./look";
import { freshMix } from "./mix";
import { Mixer } from "./mixer";
import { NextUp } from "./next-up";
import { Pads } from "./pads";
import { SongMap } from "./song-map";
import { SongSheet } from "./song-sheet";
import { type Panel, TopBar } from "./top-bar";
import { type LoadDeck, useStage } from "./use-stage";

const STILL: Status = {
  phase: "stopped",
  position: 0,
  entry: 0,
  ready: false,
  pending: null,
  looping: null,
  ending: false,
  lowered: false,
  dropouts: 0,
  time: 0,
};

/** Otra vez la misma tecla vuelve a la letra. */
const PANEL_KEYS: Record<string, Panel> = { m: "mix", p: "pads" };
const NOTATION = "acordes";

interface LiveScreenProps {
  /** La canción como se grabó. */
  song: Song;
  load: LoadDeck;
  note?: string;
  /** Es una pantalla más de la app, y se puede volver al inicio. */
  home?: boolean;
}

/** El modo pianista: se lee de lejos y se maneja con un toque, sin dejar de tocar. */
export function LiveScreen({ song: recorded, load, note, home = false }: LiveScreenProps) {
  const [arrangement, setArrangement] = useState<Arrangement>(() => savedArrangement(recorded));
  const arranged = useMemo(() => arrange(recorded, arrangement), [recorded, arrangement]);
  const [arranging, setArranging] = useState(false);
  /** Mientras se la arma, la versión que se está escuchando. */
  const [trial, setTrial] = useState<Song | null>(null);
  const song = trial ?? arranged;
  const { stage, mix, setMix, loading, problem, open } = useStage(song, load);
  const [seen, setSeen] = useState<{ song: Song; view: View } | null>(null);
  // Lo último que se vio de otra versión no sirve para esta.
  const view = useMemo(
    () => (seen?.song === song ? seen.view : look(song, STILL, 0, QUIET)),
    [seen, song],
  );
  const [panel, setPanel] = useState<Panel>("chart");
  const [details, setDetails] = useState(false);
  const [notation, setNotation] = useState<Notation>(() =>
    recall(NOTATION) === "latin" ? "latin" : "letters",
  );
  const stopped = view.mode === "waiting" || view.mode === "paused";
  const quiet = !loading && (stopped || view.mode === "padOnly") && !view.ending;
  const place = stage && view.mode !== "waiting" && view.mode !== "padOnly";

  useFrame(() => {
    const next = stage?.view();
    if (next && JSON.stringify(next) !== JSON.stringify(view)) setSeen({ song, view: next });
  });
  useWakeLock(stage !== null);
  const leave = useStayPut(home && (arranging || view.mode !== "waiting"));
  useFreeKeys();
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const shortcut = shortcutFor(event);
      const other = PANEL_KEYS[event.key.toLowerCase()];
      if (!stage || details || arranging || !(shortcut || other)) return;
      event.preventDefault();
      if (event.repeat) return;
      if (shortcut) shortcut.action(stage);
      else if (other) setPanel((now) => (now === other ? "chart" : other));
    };
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  }, [stage, details, arranging]);
  const back = () => {
    setArranging(false);
    setTrial(null);
  };

  const section = song.sections[view.section] as Section;
  const hushed = [...mix.groups, ...mix.tracks].some((channel) => channel.muted || channel.solo);
  return (
    <main data-tone={section.kind} className="h-full bg-ground text-ink select-none">
      <div
        data-panel={arranging ? "arranger" : panel}
        data-closed={!(stage || arranging) || undefined}
        className="live screen-pad mx-auto h-full max-w-6xl desk:max-w-[100rem]"
      >
        {arranging ? (
          <Arranger
            song={recorded}
            saved={arrangement}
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
              saveArrangement(recorded, next);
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
              onLeave={home && stopped ? leave : undefined}
              panel={panel}
              onPanel={setPanel}
              hushed={hushed}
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
              />
              {panel === "chart" && (
                <Chart
                  key={section.start}
                  section={section}
                  notation={notation}
                  line={place ? view.line : undefined}
                  bar={place ? view.bar : undefined}
                  position={() => stage?.position() ?? 0}
                />
              )}
              {panel === "mix" && <Mixer mix={mix} onChange={setMix} stage={stage} />}
              {panel === "pads" && (
                <Pads
                  songKey={song.key}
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
              onArrange={() => setArranging(true)}
            />
          </>
        )}
      </div>
      {details && (
        <SongSheet
          song={song}
          arranged={song !== recorded}
          // Es abrir la canción de nuevo: nunca con algo sonando.
          onArrange={quiet ? () => setArranging(true) : undefined}
          notation={notation}
          onNotation={(next) => {
            setNotation(next);
            remember(NOTATION, next);
          }}
          onReset={() => setMix(freshMix(song))}
          onClose={() => setDetails(false)}
        />
      )}
    </main>
  );
}
