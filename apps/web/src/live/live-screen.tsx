import { ArrowLeft, Repeat, SlidersHorizontal } from "lucide-react";
import { useEffect, useState } from "react";
import type { Status } from "../audio/protocol";
import { type Notation, spell } from "../song/chords";
import type { Section, Song } from "../song/demo";
import { useFrame } from "../ui/use-frame";
import { useStayPut } from "../ui/use-stay-put";
import { useTone } from "../ui/use-tone";
import { useWakeLock } from "../ui/use-wake-lock";
import { Chart } from "./chart";
import { Controls } from "./controls";
import { look, type View } from "./look";
import { NextUp } from "./next-up";
import { SoundPanel } from "./sound-panel";
import type { Stage } from "./stage";
import { Strip } from "./strip";
import { type LoadDeck, useStage } from "./use-stage";

const STILL: Status = {
  phase: "stopped",
  position: 0,
  ready: false,
  pending: null,
  looping: null,
  ending: false,
  dropouts: 0,
  time: 0,
};

/** Lo que manda un pedal de pasar páginas, y lo mismo en cualquier teclado. */
const PEDALS: Record<string, (stage: Stage) => void> = {
  PageDown: (stage) => stage.advance(),
  ArrowRight: (stage) => stage.advance(),
  PageUp: (stage) => stage.toggleRepeat(),
  ArrowLeft: (stage) => stage.toggleRepeat(),
};

interface LiveScreenProps {
  song: Song;
  load: LoadDeck;
  /** Una línea debajo del título, por ejemplo para avisar que es una muestra. */
  note?: string;
  /** Es una pantalla más de la app, y se puede volver al inicio. */
  home?: boolean;
}

/** El modo pianista: se lee de lejos y se maneja con un toque, sin dejar de tocar. */
export function LiveScreen({ song, load, note, home = false }: LiveScreenProps) {
  const { stage, channels, setChannels, loading, problem, open } = useStage(song, load);
  const [view, setView] = useState<View>(() =>
    look(song, STILL, 0, { padOnly: false, entry: 0, soon: false }),
  );
  const [panel, setPanel] = useState(false);
  const [notation, setNotation] = useState<Notation>("letters");
  const idle = view.mode === "waiting";

  useFrame(() => {
    const next = stage?.view();
    if (next && JSON.stringify(next) !== JSON.stringify(view)) setView(next);
  });
  useWakeLock(stage !== null);
  useStayPut(home && !idle);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const action = PEDALS[event.key];
      if (!stage || !action || panel) return;
      event.preventDefault();
      if (!event.repeat) action(stage);
    };
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  }, [stage, panel]);

  const section = song.sections[view.section] as Section;
  const playing = view.mode === "playing";
  useTone(section.kind);
  return (
    <main className="h-full bg-ground text-ink transition-colors duration-500 select-none">
      <div className="live screen-pad mx-auto grid h-full max-w-6xl gap-3 desk:max-w-[100rem] flat:gap-2 tight:gap-2">
        <header className="flex items-start gap-3 [grid-area:header]">
          {home && idle && (
            <a
              href="#inicio"
              aria-label="Volver al inicio"
              className="-ml-3 grid size-12 shrink-0 place-items-center"
            >
              <ArrowLeft aria-hidden className="size-6" />
            </a>
          )}
          <div className="min-w-0 flex-1">
            <h1 className="truncate text-2xl leading-tight font-bold flat:text-lg">{song.title}</h1>
            <p className="truncate text-soft flat:text-sm">
              {spell(song.key, notation)}, {song.tempo} bpm
              {note && `. ${note}`}
            </p>
          </div>
          <button
            type="button"
            onClick={() => setPanel(true)}
            aria-label="Sonido"
            className="grid size-12 shrink-0 place-items-center rounded-xl bg-raised"
          >
            <SlidersHorizontal aria-hidden className="size-6" />
          </button>
        </header>

        <div className="space-y-2 [grid-area:strip]">
          <Strip
            song={song}
            stage={stage}
            current={view.section}
            queued={view.queued?.section ?? null}
          />
          <Lights beats={song.beatsPerBar} current={view.beat} />
        </div>

        <section className="grid min-h-0 grid-rows-[auto_1fr] gap-2 [grid-area:chart] flat:gap-1">
          <Heading view={view} section={section} />
          <Chart
            section={section}
            notation={notation}
            line={playing ? view.line : undefined}
            bar={playing ? view.bar : undefined}
          />
        </section>

        <NextUp song={song} view={view} stage={stage} notation={notation} />
        <Controls
          view={view}
          stage={stage}
          loading={loading}
          problem={problem}
          open={open}
          last={view.section === song.sections.length - 1}
        />
      </div>
      {panel && (
        <SoundPanel
          channels={channels}
          onChange={setChannels}
          notation={notation}
          onNotation={setNotation}
          onClose={() => setPanel(false)}
        />
      )}
    </main>
  );
}

/** El pulso, para verlo de reojo. El primer golpe del compás es blanco. */
function Lights({ beats, current }: { beats: number; current: number }) {
  return (
    <div aria-hidden className="flex gap-1.5">
      {Array.from({ length: beats }, (_, beat) => {
        const lit = beat === 0 ? "bg-white" : "bg-bright";
        return (
          <span
            // biome-ignore lint/suspicious/noArrayIndexKey: las luces no cambian de lugar.
            key={beat}
            className={`h-3 flex-1 rounded-full flat:h-2 tight:h-2 ${beat === current ? lit : "bg-raised"}`}
          />
        );
      })}
    </div>
  );
}

function detail({ mode, ending, bar }: View, section: Section): string {
  if (mode === "waiting") return "";
  if (mode === "padOnly") return "Suena solo el pad";
  if (ending) return "Se está apagando";
  return `Compás ${bar + 1} de ${section.bars}`;
}

function Heading({ view, section }: { view: View; section: Section }) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <h2 className="flex items-center gap-2 text-3xl leading-tight font-bold text-bright flat:text-2xl tight:text-2xl">
        {section.name}
        {view.repeating && <Repeat aria-label="repitiendo" className="size-6" />}
      </h2>
      {view.mode === "countIn" ? (
        <p className="text-3xl leading-tight font-bold tabular-nums flat:text-2xl tight:text-2xl">
          Entra en {view.countdown}
        </p>
      ) : (
        <p className="text-soft tabular-nums">{detail(view, section)}</p>
      )}
    </div>
  );
}
