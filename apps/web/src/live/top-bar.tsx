import { ArrowLeft, ChevronDown, SlidersVertical, TextInitial, Waves } from "lucide-react";
import { type Notation, spell } from "../song/chords";
import { lasting, type Song } from "../song/demo";
import { Tabs } from "../ui/tabs";
import { minutes } from "../ui/time";
import { TouchButton } from "../ui/touch-button";

export type Panel = "chart" | "mix" | "pads";

const PANELS = [
  { id: "chart", name: "Letra", icon: TextInitial },
  { id: "mix", name: "Mezcla", icon: SlidersVertical },
  { id: "pads", name: "Pads", icon: Waves },
] as const;

interface TopBarProps {
  song: Song;
  notation: Notation;
  seconds: number;
  /** Una palabra al lado del título, por ejemplo para avisar que es una muestra. */
  note?: string | undefined;
  /** Cuál es del repertorio, y cuántas hay. */
  place?: { at: number; of: number } | undefined;
  /** Es una pantalla más de la app, y se puede volver al inicio. */
  home: boolean;
  /** Cómo volver. Con la música sonando no se puede: la flecha queda en su lugar, pero apagada. */
  onLeave: (() => void) | undefined;
  panel: Panel;
  onPanel: (panel: Panel) => void;
  /** Algo de la mezcla que conviene saber sin entrar. */
  mixAlert: string | false;
  /** Suena el pad. */
  padded: boolean;
  onDetails: () => void;
}

export function TopBar(props: TopBarProps) {
  const { song, notation, seconds, note, place, home, onLeave, panel, onPanel, onDetails } = props;
  const total = lasting(song);
  // En un momento con el pad solo no hay ningún pulso.
  const pulse = total > 0 || song.sections.some(({ endless }) => endless !== "pad");
  const alerts: Partial<Record<Panel, string | false>> = {
    mix: props.mixAlert,
    pads: props.padded && "suena el pad",
  };
  return (
    <header className="flex min-w-0 items-center gap-2 [grid-area:top] flat:flex-wrap flat:gap-y-1.5 desk:gap-4">
      {home && (
        <TouchButton
          means="volver"
          disabled={!onLeave}
          onTap={onLeave}
          aria-label="Volver al inicio"
          className="-mr-1.5 -ml-3 grid size-11 shrink-0 place-items-center rounded-xl transition-opacity disabled:opacity-25 flat:h-9"
        >
          <ArrowLeft aria-hidden className="size-5.5" />
        </TouchButton>
      )}
      <div className="@container relative min-w-0 flex-1 flat:flex flat:min-h-9 flat:items-center flat:justify-between flat:gap-3 desk:flex desk:items-center desk:gap-4">
        <h1 className="min-w-0 text-xl leading-tight font-semibold tracking-tight flat:text-base desk:text-2xl">
          <button
            type="button"
            aria-haspopup="dialog"
            onClick={onDetails}
            // Se abre tocando también los datos de abajo.
            className="flex max-w-full items-center gap-1 after:absolute after:inset-0 after:rounded-lg"
          >
            {place && (
              <span className="shrink-0 pr-1 font-mono text-[0.8125rem] font-medium tracking-tighter text-soft desk:text-lg">
                <span className="sr-only">{`${place.at} de ${place.of}: `}</span>
                <span aria-hidden>{`${place.at}/${place.of}`}</span>
              </span>
            )}
            <span className="truncate">{song.title}</span>
            <ChevronDown aria-hidden className="size-4.5 shrink-0 text-soft" />
          </button>
        </h1>
        <p className="mt-1 flex items-center gap-x-2 overflow-hidden font-mono text-[0.8125rem] leading-none whitespace-nowrap text-soft flat:mt-0 flat:shrink-0 desk:mt-0 desk:shrink-0 desk:text-[0.9375rem]">
          {song.key && (
            <span className="font-semibold text-ink desk:rounded-md desk:px-2 desk:py-1.5 desk:inset-ring desk:inset-ring-line">
              {spell(song.key, notation)}
            </span>
          )}
          {pulse && (
            <>
              <span className="flat:hidden desk:rounded-md desk:px-2 desk:py-1.5 desk:inset-ring desk:inset-ring-line">
                {song.tempo.toLocaleString("es")}
                <span className="hidden @min-[10.5rem]:inline"> bpm</span>
              </span>
              <span className="hidden desk:inline desk:rounded-md desk:px-2 desk:py-1.5 desk:inset-ring desk:inset-ring-line">
                {`${song.beatsPerBar}/${song.beatUnit}`}
              </span>
            </>
          )}
          {total > 0 && (
            <span className="desk:ml-2 desk:text-xl desk:text-ink">
              {minutes(seconds)}
              <span className="text-soft">{`/${minutes(total)}`}</span>
            </span>
          )}
          {note && <span className="hidden font-sans @min-[17rem]:inline">{note}</span>}
        </p>
      </div>
      <Tabs
        label="Vistas"
        tabs={PANELS.map((tab) => ({ ...tab, alert: alerts[tab.id] ?? false }))}
        value={panel}
        onChange={onPanel}
      />
    </header>
  );
}
