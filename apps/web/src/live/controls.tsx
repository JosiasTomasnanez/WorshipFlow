import {
  ArrowDownToLine,
  ArrowUpToLine,
  Feather,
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
import { Segments } from "../ui/segments";
import { LiveButton } from "./live-button";
import type { View } from "./look";
import { isClickApart, type Mix, setClickApart } from "./mix";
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
  mix: Mix;
  onMix: (mix: Mix) => void;
}

/** Solo lo que sirve en cada momento. Lo que se usa tocando está siempre en el mismo lugar. */
export function Controls({ song, view, stage, onArrange, ...opening }: ControlsProps) {
  if (!stage) return <Opening {...opening} />;
  const { mode, ending, asleep } = view;
  if (asleep) return <Asleep stage={stage} />;
  if (mode === "padOnly") return <Rescue song={song} view={view} stage={stage} />;
  if (mode === "playing" && ending) return <Ending stage={stage} />;
  if (mode === "playing" || mode === "countIn") {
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
  // Una parte sin final ya da vueltas sola, y no tiene banda: lo único que hace falta es cómo seguir.
  const endless = song.sections[section]?.endless !== undefined;
  const last = endless && !target;

  return (
    <div className="grid min-h-0 auto-rows-fr grid-cols-4 gap-2 [grid-area:controls] flat:grid-cols-2 tight:gap-1.5 tall:grid-cols-5 desk:grid-cols-9 desk:gap-3">
      <LiveButton
        icon={Repeat}
        name={repeating ? "Repitiendo" : "Repetir"}
        lit={repeating}
        aria-pressed={repeating}
        disabled={endless}
        onPress={() => stage.toggleRepeat()}
      />
      {jumping ? (
        <LiveButton icon={X} name="Cancelar" onPress={() => stage.cancelJump()} />
      ) : (
        <LiveButton
          icon={Repeat1}
          name="Una vez más"
          lit={once}
          aria-pressed={once}
          disabled={mode === "countIn" || endless}
          onPress={() => stage.again()}
        />
      )}
      <LiveButton
        wide
        icon={last ? Square : SkipForward}
        // Dice cosas distintas, pero siempre es ir para adelante. Dos toques los cuida `stage`.
        means="adelante"
        name={
          last
            ? "Terminar"
            : !jumping
              ? "Siguiente ya"
              : jumping.soon
                ? `Salta en ${beats ?? "…"}`
                : "Saltar ya"
        }
        detail={last ? "de a poco" : target?.name}
        tail={
          beats &&
          !jumping?.soon && (
            <>
              {` en ${beats}`}
              <span className="hidden sm:inline desk:hidden roomy:inline">
                {beats === 1 ? " golpe" : " golpes"}
              </span>
            </>
          )
        }
        tone={target?.kind}
        lit={jumping !== null || endless}
        disabled={(!target && !last) || mode === "countIn"}
        className="col-span-2 tall:col-span-3"
        onPress={() => stage.advance()}
      />
      <LiveButton
        icon={lowered ? ArrowUpToLine : ArrowDownToLine}
        name={lowered ? "Subir la banda" : "Bajar la banda"}
        lit={lowered}
        aria-pressed={lowered}
        disabled={endless && !lowered}
        onPress={() => stage.toggleBand()}
      />
      <Free song={song} view={view} stage={stage} className="hidden tall:flex desk:flex" />
      <PadOnly song={song} view={view} stage={stage} />
      <LiveButton icon={Pause} name="Pausa" onPress={() => stage.pause()} />
      <LiveButton
        icon={Square}
        name="Terminar"
        disabled={mode === "countIn"}
        onPress={() => stage.finish()}
      />
    </div>
  );
}

interface FreeProps extends Pick<ActionsProps, "song" | "view"> {
  stage: Stage | null;
  wide?: boolean;
  className?: string;
}

/** Un momento libre, de un solo toque. En un celu no entra con los demás: va en la vista de los pads. */
export function Free({ song, view, stage, wide = false, className }: FreeProps) {
  const { mode, ending, section, following, queued, free } = view;
  const endless = song.sections[section]?.endless !== undefined;
  const running = (mode === "playing" || mode === "countIn") && !ending && !endless;
  // Después de la última la banda vuelve con esa misma, que empieza de nuevo.
  const back = song.sections[queued?.section ?? following ?? section];
  const [name, detail] = {
    in: ["Volver con la banda", `en ${back?.name}`],
    out: ["Vuelve la banda", `en ${back?.name}`],
    none: ["Espontáneo", "repite, baja la banda y prende el pad"],
  }[free ?? "none"] as [string, string];
  return (
    <LiveButton
      icon={Feather}
      wide={wide}
      name={name}
      // En un botón angosto el nombre ya ocupa dos renglones.
      detail={wide ? detail : undefined}
      tone={free ? back?.kind : undefined}
      lit={free !== null}
      disabled={!stage || !running}
      onPress={() => stage?.toggleFree()}
      className={className}
    />
  );
}

/** De una canción cargada se puede no saber el tono: un pad en cualquier otro chocaría con ella. */
function PadOnly({ song, view, stage }: ActionsProps) {
  const lost = !song.key && view.pad === null;
  return (
    <LiveButton
      icon={Waves}
      name="Solo pad"
      detail={lost ? "sin tono" : undefined}
      disabled={lost}
      onPress={() => stage.padOnly()}
    />
  );
}

const Ending = ({ stage }: { stage: Stage }) => (
  <Row>
    <Main name="Seguir tocando" onPress={() => stage.keepPlaying()} />
    <LiveButton icon={Square} name="Parar ya" onPress={() => stage.stopNow()} />
  </Row>
);

/** Se fue la banda y queda el pad: volver es lo único que importa. */
const Rescue = ({ song, view, stage }: ActionsProps) => (
  <Row>
    <Main
      name="Volver a entrar"
      detail={`en ${song.sections[view.section]?.name} · o tocá otra parte`}
      onPress={() => stage.start()}
    />
    <LiveButton icon={Power} name="Apagar el pad" onPress={() => stage.silencePad()} />
  </Row>
);

/** Entró una llamada, o el equipo decidió que no suene nada más. */
const Asleep = ({ stage }: { stage: Stage }) => (
  <Row>
    {/* Espera al clic: es lo que el navegador acepta para volver a sonar. */}
    <Main name="Volver a sonar" detail="el equipo frenó el sonido" onTap={() => stage.wake()} />
  </Row>
);

function Resting({
  song,
  view,
  stage,
  onArrange,
}: ActionsProps & Pick<ControlsProps, "onArrange">) {
  const { mode, section, bar, pad } = view;
  const beginning = section === 0 && bar === 0;
  const from = beginning ? undefined : `desde ${song.sections[section]?.name}`;
  return (
    <Row>
      {mode === "paused" ? (
        <Main name="Seguir" detail={`desde el compás ${bar + 1}`} onPress={() => stage.advance()} />
      ) : (
        <Main name="Empezar" detail={from} onPress={() => stage.advance()} />
      )}
      <LiveButton
        icon={SkipBack}
        name="Al principio"
        disabled={beginning}
        onPress={() => stage.rewind()}
      />
      {pad === null ? (
        <PadOnly song={song} view={view} stage={stage} />
      ) : (
        <LiveButton icon={Power} name="Apagar el pad" onPress={() => stage.silencePad()} />
      )}
      <LiveButton icon={ListOrdered} name="Orden" onTap={onArrange} />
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
  onPress?: () => void;
  onTap?: () => void;
}

const Main = (props: MainProps) => <LiveButton wide lit icon={Play} {...props} />;

type OpeningProps = Omit<ControlsProps, "song" | "view" | "stage" | "onArrange">;

function Opening({ loading, problem, open, mix, onMix }: OpeningProps) {
  return (
    <div className="flex min-h-0 flex-col justify-end gap-2 [grid-area:controls]">
      {problem && (
        <p role="alert" className="text-soft">
          {problem}
        </p>
      )}
      {/* Antes de que suene: con el click de los dos lados, lo escucharía toda la iglesia. */}
      <Segments
        label="Por dónde sale el click"
        options={[
          { value: "together", name: "Todo de los dos lados" },
          { value: "apart", name: "Click de un lado, banda del otro" },
        ]}
        value={isClickApart(mix) ? "apart" : "together"}
        onChange={(value) => onMix(setClickApart(mix, value === "apart"))}
        className="*:px-2 *:leading-tight *:text-balance"
      />
      {loading ? (
        <div
          // Se puede consultar cuánto falta, pero no se lee cada pista en voz alta.
          role="progressbar"
          aria-label="Preparando la canción"
          aria-valuenow={Math.round((loading.done ?? 0) * 100)}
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
          onTap={open}
          className="h-18 tiny:h-15"
        />
      )}
    </div>
  );
}
