import {
  ArrowDownToLine,
  ArrowUpToLine,
  ListOrdered,
  Pause,
  Play,
  Power,
  Repeat,
  Repeat1,
  SkipBack,
  SkipForward,
  Square,
  Waves,
  X,
} from "lucide-react";
import type { ReactNode } from "react";
import type { Song } from "../song/demo";
import { press } from "../ui/press";
import { LiveButton } from "./live-button";
import type { View } from "./look";
import type { Stage } from "./stage";
import type { Loading } from "./use-stage";

interface ControlsProps {
  song: Song;
  view: View;
  stage: Stage | null;
  loading: Loading | null;
  problem: string | null;
  open: () => void;
  /** Elegir antes en qué partes se corta y en qué orden van. */
  onArrange: () => void;
}

/** Solo lo que sirve en cada momento. Lo que se usa tocando está siempre en el mismo lugar. */
export function Controls(props: ControlsProps) {
  const { song, view, stage, loading, problem, open, onArrange } = props;
  if (!stage) return <Opening loading={loading} problem={problem} open={open} />;
  if (view.mode === "countIn" || (view.mode === "playing" && !view.ending)) {
    return <Playing song={song} view={view} stage={stage} />;
  }
  return <Resting song={song} view={view} stage={stage} onArrange={onArrange} />;
}

interface ActionsProps {
  song: Song;
  view: View;
  stage: Stage;
}

function Playing({ song, view, stage }: ActionsProps) {
  const { mode, section, following, queued, repeating, lowered } = view;
  const once = queued?.section === section;
  const jumping = queued && !once ? queued : null;
  const target = song.sections[jumping?.section ?? following ?? -1];
  const beats = jumping?.beats ?? null;

  return (
    <div className="grid min-h-0 auto-rows-fr grid-cols-4 gap-2 [grid-area:controls] flat:grid-cols-2 tight:gap-1.5 desk:grid-cols-8 desk:gap-3">
      <LiveButton
        icon={Repeat}
        name={repeating ? "Repitiendo" : "Repetir"}
        lit={repeating}
        aria-pressed={repeating}
        {...press(() => stage.toggleRepeat())}
      />
      {jumping ? (
        <LiveButton icon={X} name="Cancelar" {...press(() => stage.cancelJump())} />
      ) : (
        <LiveButton
          icon={Repeat1}
          name="Una vez más"
          lit={once}
          aria-pressed={once}
          disabled={mode === "countIn"}
          {...press(() => stage.again())}
        />
      )}
      <LiveButton
        wide
        icon={SkipForward}
        name={!jumping ? "Siguiente ya" : jumping.soon ? `Salta en ${beats ?? "…"}` : "Saltar ya"}
        detail={target && `${target.name}${beats && !jumping?.soon ? ` en ${beats}` : ""}`}
        tone={target?.kind}
        lit={jumping !== null}
        disabled={!target || mode === "countIn"}
        className="col-span-2"
        {...press(() => stage.advance())}
      />
      <LiveButton
        icon={lowered ? ArrowUpToLine : ArrowDownToLine}
        name={lowered ? "Subir pistas" : "Bajar pistas"}
        lit={lowered}
        aria-pressed={lowered}
        {...press(() => stage.toggleBand())}
      />
      <LiveButton icon={Waves} name="Solo pad" {...press(() => stage.padOnly())} />
      <LiveButton icon={Pause} name="Pausa" {...press(() => stage.pause())} />
      <LiveButton
        icon={Square}
        name="Terminar"
        disabled={mode === "countIn"}
        {...press(() => stage.finish())}
      />
    </div>
  );
}

function Resting({
  song,
  view,
  stage,
  onArrange,
}: ActionsProps & Pick<ControlsProps, "onArrange">) {
  const { mode, ending, section, bar, seconds } = view;
  const { name } = song.sections[section] as Song["sections"][number];
  if (mode === "playing" && ending) {
    return (
      <Row>
        <Main name="Seguir tocando" onPress={() => stage.keepPlaying()} />
        <LiveButton icon={Square} name="Parar ya" {...press(() => stage.stopNow())} />
      </Row>
    );
  }
  const beginning = seconds === 0;
  if (mode === "padOnly") {
    return (
      <Row>
        <Main
          name={beginning ? "Empezar" : "Volver a entrar"}
          detail={beginning ? undefined : `en ${name}`}
          onPress={() => stage.start()}
        />
        <LiveButton icon={Power} name="Apagar el pad" {...press(() => stage.silencePad())} />
      </Row>
    );
  }
  const paused = mode === "paused";
  return (
    <Row>
      <Main
        name={paused ? "Seguir" : "Empezar"}
        detail={paused ? `desde el compás ${bar + 1}` : beginning ? undefined : `desde ${name}`}
        onPress={() => stage.advance()}
      />
      {!beginning && (
        <LiveButton icon={SkipBack} name="Al principio" {...press(() => stage.rewind())} />
      )}
      <LiveButton icon={Waves} name="Solo pad" {...press(() => stage.padOnly())} />
      <LiveButton icon={ListOrdered} name="Orden" onClick={onArrange} />
    </Row>
  );
}

/** El primero es el que conviene tocar: en un celu tiene una fila entera, y en la compu casi toda. */
const Row = ({ children }: { children: ReactNode }) => (
  <div className="flex min-h-0 flex-wrap content-stretch gap-2 [grid-area:controls] *:min-w-0 *:flex-1 *:first:basis-full flat:flex-col flat:flex-nowrap flat:*:min-h-0 flat:*:first:flex-[1.4] flat:*:first:basis-0 tight:gap-1.5 desk:flex-nowrap desk:gap-3 desk:*:first:flex-5 desk:*:first:basis-0">
    {children}
  </div>
);

interface MainProps {
  name: string;
  detail?: string | undefined;
  onPress: () => void;
}

const Main = ({ name, detail, onPress }: MainProps) => (
  <LiveButton wide lit icon={Play} name={name} detail={detail} {...press(onPress)} />
);

type OpeningProps = Pick<ControlsProps, "loading" | "problem" | "open">;

function Opening({ loading, problem, open }: OpeningProps) {
  return (
    <div className="flex min-h-0 flex-col justify-end gap-2 [grid-area:controls]">
      {problem && <p className="text-soft">{problem}</p>}
      {loading ? (
        <div
          role="status"
          className="relative grid h-18 place-items-center overflow-hidden rounded-2xl bg-raised text-lg font-semibold tabular-nums tiny:h-15"
        >
          <span
            aria-hidden
            className="absolute inset-0 origin-left bg-white/14 transition-transform duration-300"
            style={{ transform: `scaleX(${loading.done ?? 0})` }}
          />
          <span className="relative">{loading.text}</span>
        </div>
      ) : (
        // Espera al clic: es lo que el navegador acepta para empezar a sonar.
        <LiveButton
          wide
          lit
          icon={Play}
          name={problem ? "Probar de nuevo" : "Cargar la canción"}
          onClick={open}
          className="h-18 tiny:h-15"
        />
      )}
    </div>
  );
}
