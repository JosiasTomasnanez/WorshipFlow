import {
  ArrowLeft,
  ChevronDown,
  Headphones,
  SlidersVertical,
  TextInitial,
  Waves,
} from "lucide-react";
import type { ReactNode } from "react";
import { type Notation, spell } from "../song/chords";
import { lasting, type Song } from "../song/demo";
import { AlertDot } from "../ui/alert-dot";
import { Name } from "../ui/name";
import { Tabs } from "../ui/tabs";
import { minutes } from "../ui/time";
import { TouchButton } from "../ui/touch-button";

export type Panel = "chart" | "mix" | "pads" | "rehearsal";

const CHART = { id: "chart", name: "Letra", icon: TextInitial } as const;
const MIX = { id: "mix", name: "Mezcla", icon: SlidersVertical } as const;
/** Lo que se puede ver desde otro equipo. */
export const REMOTE_PANELS = [CHART, MIX];
const PANELS = [CHART, MIX, { id: "pads", name: "Pads", icon: Waves }] as const;
/** Ensayando no hacen falta los pads: en su lugar está lo que sirve para practicar. */
const REHEARSAL = { id: "rehearsal", name: "Ensayo", icon: Headphones } as const;

interface TopBarProps {
  song: Song;
  notation: Notation;
  seconds: number;
  /** En qué orden va, si no es el de siempre. */
  order?: string | undefined;
  /** Cuál es del repertorio, y cuántas hay. */
  place?: { at: number; of: number } | undefined;
  /** Es una pantalla más de la app, y se puede volver al inicio. */
  home: boolean;
  /** Cómo volver. Con la música sonando no se puede: la flecha queda en su lugar, pero apagada. */
  onLeave?: (() => void) | undefined;
  /** Qué dice la flecha, si no lleva al inicio. */
  leaving?: string | undefined;
  onDetails: () => void;
  /** Algo de lo que se abre tocando el título, que conviene saber sin entrar. */
  alert?: string | false;
  /** Lo que va a la derecha. */
  children: ReactNode;
}

export function TopBar(props: TopBarProps) {
  const { song, notation, seconds, order, place, home, onLeave, onDetails, children } = props;
  const { alert = false, leaving = "Volver al inicio" } = props;
  const total = lasting(song);
  // En un momento con el pad solo no hay ningún pulso.
  const pulse = total > 0 || song.sections.some(({ endless }) => endless !== "pad");
  return (
    <header className="flex min-w-0 items-center gap-2 [grid-area:top] flat:flex-wrap flat:gap-y-1.5 desk:gap-4">
      {home && (
        <TouchButton
          means="volver"
          disabled={!onLeave}
          onTap={onLeave}
          aria-label={leaving}
          className="-mr-1.5 -ml-3 grid size-11 shrink-0 place-items-center rounded-xl transition-opacity disabled:opacity-25 flat:h-9"
        >
          <ArrowLeft aria-hidden className="size-5.5" />
        </TouchButton>
      )}
      <div className="@container relative min-w-0 flex-1 desk:flex desk:items-center desk:gap-4">
        <h1 className="min-w-0 text-xl leading-[1.1] font-semibold tracking-tight desk:text-2xl">
          <button
            type="button"
            aria-haspopup="dialog"
            onClick={onDetails}
            // Se abre tocando también los datos de abajo.
            className="flex h-7.5 max-w-full items-center gap-1 text-left after:absolute after:inset-0 after:rounded-lg flat:h-5 tight:h-6.5 desk:h-9"
          >
            {place && (
              <>
                <span className="sr-only">{`${place.at} de ${place.of}: `}</span>
                <span
                  aria-hidden
                  className="hidden shrink-0 pr-1 font-mono text-lg font-medium tracking-tighter text-soft desk:inline"
                >
                  {`${place.at}/${place.of}`}
                </span>
              </>
            )}
            <Name title snug>
              {song.title}
            </Name>
            <span className="relative shrink-0">
              <ChevronDown aria-hidden className="size-4.5 text-soft" />
              {alert && <AlertDot className="absolute -top-1 -right-1">{alert}</AlertDot>}
            </span>
          </button>
        </h1>
        {/* De lo que más importa a lo que menos: lo que no entra pasa a otro renglón, que no se ve. */}
        <p className="mt-1 flex h-[1em] flex-wrap gap-x-2 overflow-hidden font-mono text-[0.8125rem] leading-none whitespace-nowrap text-soft flat:mt-0.5 tight:mt-0.75 desk:mt-0 desk:h-auto desk:shrink-0 desk:flex-nowrap desk:items-center desk:text-[0.9375rem]">
          {place && (
            <span aria-hidden className="desk:hidden">
              {`${place.at}/${place.of}`}
            </span>
          )}
          {song.key && (
            <span className="font-semibold text-ink desk:rounded-md desk:px-2 desk:py-1.5 desk:inset-ring desk:inset-ring-line">
              {spell(song.key, notation)}
            </span>
          )}
          {total > 0 && (
            <>
              <span className="desk:order-1 desk:ml-2 desk:text-xl desk:text-ink">
                {minutes(seconds)}
              </span>
              <span className="-ml-2 desk:order-1 desk:text-xl">{`/${minutes(total)}`}</span>
            </>
          )}
          {/* Si no entra entero se corta: igual se lo reconoce. */}
          {order && (
            <span className="max-w-max min-w-0 flex-1 basis-8 truncate font-sans desk:order-1 desk:max-w-64 desk:flex-none">
              {order}
            </span>
          )}
          {pulse && (
            <>
              <span className="desk:rounded-md desk:px-2 desk:py-1.5 desk:inset-ring desk:inset-ring-line">
                {song.tempo.toLocaleString("es", { maximumFractionDigits: 1 })}
                <span className="hidden @min-[16rem]:inline"> bpm</span>
              </span>
              <span className="hidden desk:inline desk:rounded-md desk:px-2 desk:py-1.5 desk:inset-ring desk:inset-ring-line">
                {`${song.beatsPerBar}/${song.beatUnit}`}
              </span>
            </>
          )}
        </p>
      </div>
      {children}
    </header>
  );
}

interface PanelTabsProps {
  panel: Panel;
  onPanel: (panel: Panel) => void;
  /** Algo de la mezcla que conviene saber sin entrar. */
  mixAlert: string | false;
  /** Suena el pad. */
  padded: boolean;
  /** Se la está ensayando. */
  rehearsing: boolean;
}

export function PanelTabs(props: PanelTabsProps) {
  const { panel, onPanel, mixAlert, padded, rehearsing } = props;
  const panels = rehearsing ? [REHEARSAL, ...PANELS.slice(0, -1)] : PANELS;
  const alerts: Partial<Record<Panel, string | false>> = {
    mix: mixAlert,
    pads: padded && "suena el pad",
  };
  return (
    <Tabs
      label="Vistas"
      tabs={panels.map((tab) => ({ ...tab, alert: alerts[tab.id] ?? false }))}
      value={panel}
      onChange={onPanel}
    />
  );
}
