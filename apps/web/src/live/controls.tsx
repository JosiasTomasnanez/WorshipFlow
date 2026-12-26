import {
  ArrowDownToLine,
  ArrowUpToLine,
  Feather,
  Headphones,
  Link2,
  ListMusic,
  ListOrdered,
  LogOut,
  Pause,
  Play,
  Power,
  Repeat,
  Repeat1,
  RotateCw,
  SkipBack,
  SkipForward,
  Square,
  Waves,
  X,
} from "lucide-react";
import type { ReactNode } from "react";
import { isSpread } from "../audio/outputs";
import { PASS_ICONS } from "../setlist/pass-sheet";
import type { Song } from "../song/demo";
import { isMoment } from "../song/moment";
import { toneOf } from "../song/tone";
import { Segments } from "../ui/segments";
import type { SongHands } from "./hands";
import { type Around, type Coming, HOOKED } from "./lineup";
import { LiveButton } from "./live-button";
import type { View } from "./look";
import { isClickApart, isSpreadOut, type Mix, setClickApart } from "./mix";
import { Outputs } from "./mixer";
import type { Loading } from "./opened";

interface ControlsProps {
  song: Song;
  view: View;
  stage: SongHands | null;
  loading: Loading | null;
  problem: string | null;
  open: () => void;
  /** Elegir antes en qué partes se corta y en qué orden van. */
  onArrange: () => void;
  mix: Mix;
  onMix: (mix: Mix) => void;
  /** Las demás del repertorio, si se está tocando uno. */
  around: Around | null;
  /** Ir a ensayarla en vez de tocarla. */
  onRehearse?: (() => void) | undefined;
  /** Es un ensayo, con auriculares: el click no lo oye nadie más. Así se sale de él. */
  onExit?: (() => void) | undefined;
}

export function Controls({ song, view, stage, onArrange, around, ...opening }: ControlsProps) {
  if (!stage && around?.program.running) return <Arriving {...opening} around={around} />;
  if (!stage) return <Opening {...opening} around={around} bare={isMoment(song)} />;
  if (view.asleep) return <Asleep stage={stage} />;
  return <Actions {...{ song, view, stage, around, onArrange }} />;
}

interface ActionsProps extends Pick<ControlsProps, "song" | "view" | "around"> {
  stage: SongHands;
}

interface RestingProps extends ActionsProps {
  /** Sin esto, no se puede armar el orden desde acá. */
  onArrange?: () => void;
}

/** Solo lo que sirve en cada momento. Lo que se usa tocando está siempre en el mismo lugar. */
export function Actions({ onArrange, ...now }: RestingProps) {
  const { mode, ending } = now.view;
  if (mode === "padOnly") return <Rescue {...now} />;
  if (mode === "playing" && ending) return <Ending stage={now.stage} />;
  if (mode === "playing" || mode === "countIn") return <Playing {...now} />;
  return <Resting {...now} {...(onArrange && { onArrange })} />;
}

function Playing({ song, view, stage, around }: ActionsProps) {
  const { mode, section, following, queued, repeating, lowered } = view;
  const coming = around?.coming ?? null;
  const [first] = coming?.song.sections ?? [];
  // Ya van a otra canción: lo que se había pedido de esta no cuenta más.
  const passing = coming?.hurrying === true;
  const once = queued?.section === section;
  const jumping = queued && !once && !passing ? queued : null;
  const target = song.sections[jumping?.section ?? following ?? -1];
  const beats = jumping?.beats ?? null;
  // Una parte sin final ya da vueltas sola, y no tiene banda: lo único que hace falta es cómo seguir.
  const endless = song.sections[section]?.endless !== undefined;
  const last = endless && !target;
  // A la última parte le queda una sola cosa por decidir: si la otra canción arranca sola.
  const hooking = coming && !target && !endless && !passing ? coming : null;
  const hooked = hooking !== null && hooking.pass !== "wait";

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
      {jumping || passing ? (
        <LiveButton
          icon={X}
          name="Cancelar"
          onPress={() => (passing ? around?.program.cancel() : stage.cancelJump())}
        />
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
      {hooking || passing ? (
        <LiveButton
          wide
          icon={passing ? SkipForward : hooked ? PASS_ICONS[(coming as Coming).pass] : Link2}
          name={passing ? "Ya viene" : HOOKED[(coming as Coming).pass]}
          detail={coming?.title}
          tone={first && toneOf(first)}
          lit={passing || hooked}
          aria-pressed={passing ? undefined : hooked}
          disabled={mode === "countIn" && !passing}
          className="col-span-2 tall:col-span-3"
          onPress={() => !passing && around?.program.link(!hooked)}
        />
      ) : (
        <LiveButton
          wide
          icon={last && !coming ? Square : SkipForward}
          // Dice cosas distintas, pero siempre es ir para adelante. Dos toques los cuida `stage`.
          means="adelante"
          name={
            last && !coming
              ? "Terminar"
              : !jumping
                ? "Siguiente ya"
                : jumping.soon
                  ? `Salta en ${beats ?? "…"}`
                  : "Saltar ya"
          }
          detail={target?.name ?? (last ? (coming?.title ?? "de a poco") : undefined)}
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
          tone={target ? toneOf(target) : last && first ? toneOf(first) : undefined}
          lit={jumping !== null || endless}
          disabled={(!target && !last) || mode === "countIn"}
          className="col-span-2 tall:col-span-3"
          onPress={() => stage.advance()}
        />
      )}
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
  stage: SongHands | null;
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
      tone={free && back ? toneOf(back) : undefined}
      lit={free !== null}
      disabled={!stage || !running}
      onPress={() => stage?.toggleFree()}
      className={className}
    />
  );
}

/** De una canción cargada se puede no saber el tono: un pad en cualquier otro chocaría con ella. */
function PadOnly({ song, view, stage }: Omit<ActionsProps, "around">) {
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

const Ending = ({ stage }: { stage: SongHands }) => (
  <Row>
    <Main name="Seguir tocando" onPress={() => stage.keepPlaying()} />
    <LiveButton icon={Square} name="Parar ya" onPress={() => stage.stopNow()} />
  </Row>
);

/** Se fue la banda y queda el pad: volver es lo único que importa. */
const Rescue = ({ song, view, stage, around }: ActionsProps) => (
  <Row>
    <Main
      name="Volver a entrar"
      detail={`en ${song.sections[view.section]?.name} · o tocá otra parte`}
      onPress={() => stage.start()}
    />
    <LiveButton icon={Power} name="Apagar el pad" onPress={() => stage.silencePad()} />
    {around && <List around={around} />}
  </Row>
);

/** Entró una llamada, o el equipo decidió que no suene nada más. */
const Asleep = ({ stage }: { stage: SongHands }) => (
  <Row>
    {/* Espera al clic: es lo que el navegador acepta para volver a sonar. */}
    <Main name="Volver a sonar" detail="el equipo frenó el sonido" onTap={() => stage.wake()} />
  </Row>
);

function Resting({ song, view, stage, around, onArrange }: RestingProps) {
  const { mode, section, bar, pad } = view;
  const beginning = section === 0 && bar === 0;
  const from = beginning ? undefined : `desde ${song.sections[section]?.name}`;
  // Lo que había que acordarse, justo cuando hace falta.
  const note = around?.lineup.rows[around.program.at]?.note;
  return (
    <Row>
      {mode === "paused" ? (
        <Main name="Seguir" detail={`desde el compás ${bar + 1}`} onPress={() => stage.advance()} />
      ) : (
        <Main name="Empezar" detail={from ?? note} long={!from} onPress={() => stage.advance()} />
      )}
      {beginning && around && around.program.previous !== null ? (
        <Previous around={around} />
      ) : (
        <LiveButton
          icon={SkipBack}
          name="Al principio"
          disabled={beginning}
          onPress={() => stage.rewind()}
        />
      )}
      {pad === null ? (
        <PadOnly song={song} view={view} stage={stage} />
      ) : (
        <LiveButton icon={Power} name="Apagar el pad" onPress={() => stage.silencePad()} />
      )}
      {around ? (
        <List around={around} />
      ) : (
        onArrange && <LiveButton icon={ListOrdered} name="Orden" onTap={onArrange} />
      )}
    </Row>
  );
}

const List = ({ around, className }: { around: Around; className?: string }) => (
  <LiveButton icon={ListMusic} name="Lista" onTap={around.onList} className={className} />
);

function Previous({ around: { program } }: { around: Around }) {
  const { previous } = program;
  return (
    <LiveButton
      icon={SkipBack}
      name="La anterior"
      disabled={previous === null}
      onPress={() => previous !== null && program.goTo(previous)}
    />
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
  long?: boolean;
  onPress?: () => void;
  onTap?: () => void;
}

const Main = (props: MainProps) => <LiveButton wide lit icon={Play} {...props} />;

interface ArrivingProps extends Pick<ControlsProps, "loading" | "problem" | "open"> {
  around: Around;
}

/** Se pasó a otra canción, y todavía no está lista. Lo demás ya estaba andando, y sigue en su lugar. */
const Arriving = ({ loading, problem, open, around }: ArrivingProps) => (
  <Row>
    {problem ? (
      <p
        role="alert"
        className="flex items-center overflow-hidden px-1 text-[0.9375rem] leading-snug text-pretty text-soft tight:text-sm tight:leading-tight desk:px-4 desk:text-lg desk:leading-snug"
      >
        {problem}
      </p>
    ) : (
      <Progress loading={loading ?? { text: "Cargando" }} />
    )}
    {problem && <LiveButton icon={RotateCw} name="Probar de nuevo" lit onTap={open} />}
    <Previous around={around} />
    <List around={around} />
  </Row>
);

const Progress = ({ loading, className = "" }: { loading: Loading; className?: string }) => (
  <div
    // Se puede consultar cuánto falta, pero no se lee cada pista en voz alta.
    role="progressbar"
    aria-label="Preparando la canción"
    aria-valuenow={Math.round((loading.done ?? 0) * 100)}
    className={`relative grid place-items-center overflow-hidden rounded-2xl bg-raised text-lg font-semibold tabular-nums ${className}`}
  >
    <span
      aria-hidden
      className="absolute inset-0 origin-left bg-white/14 transition-transform duration-300"
      style={{ transform: `scaleX(${loading.done ?? 0})` }}
    />
    <span className="relative px-3 text-center leading-tight text-balance">{loading.text}</span>
  </div>
);

/** Al lado del que carga la canción. */
const BESIDE = "w-22 flat:h-14 flat:w-full desk:w-32";

interface OpeningProps extends Omit<ControlsProps, "song" | "view" | "stage" | "onArrange"> {
  /** No hay ninguna canción que cargar: solo se prende el sonido. */
  bare: boolean;
}

function Opening(props: OpeningProps) {
  const { loading, problem, open, mix, onMix, around, bare, onRehearse, onExit } = props;
  return (
    <div className="flex min-h-0 flex-col justify-end gap-2 [grid-area:controls]">
      {problem && (
        <p role="alert" className="text-soft">
          {problem}
        </p>
      )}
      {/* Antes de que suene: con el click de los dos lados, lo escucharía toda la iglesia. */}
      {!onExit && isSpreadOut(mix) && (
        <Outputs
          mix={mix}
          onChange={onMix}
          className="flex min-h-11 items-center justify-center gap-3 rounded-xl px-4 text-sm font-semibold"
        />
      )}
      {!onExit && !isSpreadOut(mix) && isSpread() && (
        <p role="alert" data-tone="careful" className="text-sm leading-snug text-bright">
          No se ve la consola: sale todo por dos canales, como con el cable.
        </p>
      )}
      {!onExit && !isSpreadOut(mix) && (
        <Segments
          label="Por dónde sale el click"
          options={[
            { value: "together", name: "Todo de los dos lados" },
            { value: "apart", name: "Click de un lado, banda del otro" },
          ]}
          value={isClickApart(mix) ? "apart" : "together"}
          onChange={(value) => onMix(setClickApart(mix, value === "apart"))}
          // Acostado, con el aviso y la lista no entra. Ya se eligió antes de que fallara.
          className={`*:px-2 *:leading-tight *:text-balance ${problem && around ? "flat:hidden" : ""}`}
        />
      )}
      {loading ? (
        <Progress loading={loading} className="h-18 tiny:h-15" />
      ) : (
        <div className="flex gap-2 flat:flex-col">
          {/* Espera al clic: es lo que el navegador acepta para empezar a sonar. */}
          <LiveButton
            wide
            lit
            icon={Play}
            name={problem ? "Probar de nuevo" : bare ? "Prender el sonido" : "Cargar la canción"}
            onTap={open}
            className="h-18 flex-1 flat:flex-none tiny:h-15"
          />
          {around && <List around={around} className={BESIDE} />}
          {onRehearse && (
            <LiveButton icon={Headphones} name="Ensayar" onTap={onRehearse} className={BESIDE} />
          )}
          {onExit && <LiveButton icon={LogOut} name="Salir" onTap={onExit} className={BESIDE} />}
        </div>
      )}
    </div>
  );
}
