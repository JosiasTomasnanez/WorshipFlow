import { Repeat, Repeat1 } from "lucide-react";
import type { Section } from "../song/demo";
import { Name } from "../ui/name";
import { TouchButton } from "../ui/touch-button";
import { ClickLevel, useBriefly } from "./click-level";
import type { View } from "./look";
import type { Mix } from "./mix";

interface CounterProps {
  view: View;
  section: Section;
  /** Si va varias veces seguidas, cuál es esta y cuántas son. */
  turn: [at: number, of: number] | null;
  beatsPerBar: number;
  /** El volumen del click. Sin esto, desde acá no se cambia. */
  mix?: Mix;
  onMix?: (mix: Mix) => void;
}

/** Dónde estamos: la parte, el compás y el golpe. Se ve en todas las vistas. */
export function Counter({ view, section, turn, beatsPerBar, mix, onMix }: CounterProps) {
  const [tuning, keepTuning] = useBriefly();
  const once = view.queued?.section === view.section;
  const Mark = view.repeating ? Repeat : once ? Repeat1 : null;
  const pulse = view.mode !== "padOnly" && !view.ending && !view.asleep;
  const lights = <Lights beatsPerBar={beatsPerBar} beat={view.beat} />;
  const level = mix && onMix && { mix, onMix };
  return (
    <header className="flex h-(--head) shrink-0 items-center justify-between gap-3 border-b border-line px-4 text-3xl leading-none max-[380px]:text-[1.625rem] flat:text-2xl tight:text-[1.625rem] desk:px-6.5 desk:text-[clamp(2rem,5.4dvh,2.75rem)]">
      <h2 className="flex h-[calc(100%-0.25rem)] min-w-0 items-center gap-2 leading-[1.02] font-bold tracking-[-0.035em] text-bright">
        <Name title className="pb-[0.12em]">
          {section.name}
        </Name>
        {turn && (
          <span
            className={`shrink-0 font-mono text-[0.56em] font-semibold tracking-tighter text-bright/75 ${section.name.length > 6 ? "hidden sm:inline" : ""}`}
          >
            <span className="sr-only">{`vez ${turn[0]} de ${turn[1]}`}</span>
            <span aria-hidden>
              {turn[0]}/{turn[1]}
            </span>
          </span>
        )}
        {Mark && (
          <Mark
            aria-label={view.repeating ? "repitiendo" : "una vez más"}
            // En un celu ya lo dicen el mapa y el botón, y acá no entra.
            className="hidden size-[0.7em] shrink-0 stroke-[2.5] sm:block"
          />
        )}
      </h2>
      {/* Ocupa siempre lo mismo: si no, el nombre cambiaría de tamaño al empezar o al parar. */}
      <div className="relative grid shrink-0 grid-cols-[minmax(6.2rem,auto)_auto] items-center justify-items-end gap-x-1.5 self-stretch *:row-start-1 sm:grid-cols-[minmax(8rem,auto)_auto] sm:gap-x-3.5 desk:grid-cols-[minmax(10rem,auto)_auto] desk:gap-x-6.5">
        <div className={`col-start-1 ${pulse ? "" : "col-end-3"} ${tuning ? "invisible" : ""}`}>
          <Place view={view} section={section} />
        </div>
        <span className={`col-start-2 max-[340px]:hidden ${pulse && !tuning ? "" : "invisible"}`}>
          {level && (
            <TouchButton
              // Al cerrarse solo, un toque que venía para «más» no lo tiene que abrir de nuevo.
              means={`volumen del click ${tuning}`}
              aria-label="Volumen del click"
              onPress={keepTuning}
              className="relative block rounded-lg bg-white/6 px-1 py-2 before:absolute before:-inset-3 sm:px-2 tiny:py-1.5 half:py-1 desk:py-2.5 roomy:hidden"
            >
              {lights}
            </TouchButton>
          )}
          <span className={level && "hidden roomy:block"}>{lights}</span>
        </span>
        {level && tuning && (
          <ClickLevel
            {...level}
            onUse={keepTuning}
            className="absolute inset-x-0 inset-y-1 half:inset-y-0.5 roomy:hidden"
          />
        )}
        {level && <ClickLevel {...level} className="hidden h-11 roomy:flex desk:h-12" />}
      </div>
    </header>
  );
}

function Place({ view, section }: { view: View; section: Section }) {
  const { mode, ending, bar, countdown, pad, asleep } = view;
  const { bars, endless } = section;
  if (asleep) return <Note>No está saliendo sonido</Note>;
  if (mode === "padOnly") return <Note>Suena solo el pad</Note>;
  if (ending) return <Note>Se está apagando</Note>;
  if (mode === "waiting") {
    if (pad !== null) return <Note>Suena el pad</Note>;
    if (!endless) return <Note>{bars === 1 ? "1 compás" : `${bars} compases`}</Note>;
  }
  if (mode === "countIn") {
    return (
      <p className="flex items-center gap-[0.35em] sm:items-baseline">
        <span className="max-w-min text-right text-[0.56em] leading-none font-medium text-soft sm:max-w-none sm:text-[0.62em]">
          Entra en
        </span>{" "}
        <span className="font-mono font-semibold">{countdown}</span>
      </p>
    );
  }
  if (endless) return <Note>Sin final</Note>;
  return (
    <p
      className={`font-mono font-semibold tracking-tighter ${mode === "paused" ? "text-soft" : ""}`}
    >
      <span className="sr-only">{`Compás ${bar + 1} de ${bars}`}</span>
      <span aria-hidden>
        {bar + 1}
        <span className="px-[0.3em] font-sans text-[0.62em] font-medium tracking-normal text-soft">
          de
        </span>
        {bars}
      </span>
    </p>
  );
}

const Note = ({ children }: { children: string }) => (
  <p className="max-w-[6.2em] text-right text-base leading-tight font-medium text-balance text-soft sm:max-w-none desk:text-xl">
    {children}
  </p>
);

/**
 * El pulso, para verlo de reojo. El primer golpe del compás es blanco. Un 9/8 y un 12/8 van de a tres:
 * así se sienten, y doce luces no entran en un celu.
 */
export function Lights({ beatsPerBar, beat: now }: { beatsPerBar: number; beat: number }) {
  const each = beatsPerBar > 6 && beatsPerBar % 3 === 0 ? 3 : 1;
  const beats = beatsPerBar / each;
  const current = Math.floor(now / each);
  return (
    <span aria-hidden className={`flex desk:gap-2 ${beats > 4 ? "gap-1" : "gap-1.5"}`}>
      {Array.from({ length: beats }, (_, beat) => {
        const lit =
          beat === 0
            ? "bg-white shadow-[0_0_1em_rgb(255_255_255/0.55)]"
            : "bg-bright shadow-[0_0_1em_var(--tone)]";
        return (
          <span
            // biome-ignore lint/suspicious/noArrayIndexKey: las luces no cambian de lugar.
            key={beat}
            className={`rounded-[28%] text-base ${beats > 4 ? "size-3 desk:size-4.5" : "size-4 flat:size-3.5 tight:size-3.5 desk:size-6"} ${beat === current ? lit : "bg-white/12"}`}
          />
        );
      })}
    </span>
  );
}
