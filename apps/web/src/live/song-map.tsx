import { ArrowRight, Infinity as Endless, Repeat, Repeat1 } from "lucide-react";
import { type CSSProperties, useLayoutEffect } from "react";
import type { Section, Song } from "../song/demo";
import { toneOf } from "../song/tone";
import { Name } from "../ui/name";
import { TouchButton } from "../ui/touch-button";
import { useProgress } from "../ui/use-progress";
import { type Size, useSize } from "../ui/use-size";
import { Wave } from "../ui/wave";
import { split } from "./layout";
import { progress, type View } from "./look";

/** Desde este ancho cada parte ocupa lo que dura. En un celu van en columnas iguales. */
const WIDE = 560;
/** Con filas más bajas que esto queda solo el nombre: la onda no se entendería. */
const LOW = 44;
/** Lo que ocupa cada letra, y el borde de cada parte. Un poco de más: ningún nombre queda afuera. */
const LETTER = 0.55;
const EDGE = 26;
/** Compases que ocupa una parte que no termina. */
const ENDLESS = 3;

function layout(names: readonly string[], { width, font }: Size) {
  if (width >= WIDE) {
    const sizes = names.map((name) => name.length * LETTER * font + EDGE);
    return { rows: split(sizes, width), columns: 0 };
  }
  const columns = Math.min(6, Math.max(4, Math.ceil(names.length / 4)));
  const rows = Array.from({ length: Math.ceil(names.length / columns) }, (_, row) =>
    Array.from({ length: columns }, (_, column) => row * columns + column),
  );
  return { rows, columns };
}

interface SongMapProps {
  label: string;
  song: Song;
  /** Por dónde va la canción, y el cuadro que se está oyendo. */
  view?: View;
  position?: () => number;
  /** La parte elegida, cuando no es para tocar sino para armar la canción. */
  chosen?: number;
  /** Qué pasa al tocar una parte. Sin esto están apagadas. */
  onPick?: ((index: number) => void) | undefined;
  /** Está en un lugar que se desliza: responde recién al levantar el dedo. */
  slides?: boolean;
}

/**
 * La canción entera de un vistazo, y se toca una parte para ir. Entran siempre todas, sin deslizar:
 * cada una se encuentra de memoria en el mismo lugar.
 */
export function SongMap({ label, song, ...map }: SongMapProps) {
  const [box, size, measure] = useSize<HTMLFieldSetElement>(song);
  const names = song.sections.map((section) => section.name);
  const { rows, columns } = layout(names, size);
  // Al girar el equipo puede ir en más filas, y el alto de cada una decide si entra la onda.
  // biome-ignore lint/correctness/useExhaustiveDependencies: el alto cambia con la cantidad de filas.
  useLayoutEffect(measure, [rows.length, measure]);
  const style = { "--rows": rows.length, "--columns": columns } as CSSProperties;
  return (
    <fieldset
      ref={box}
      // Acá llega el disco de la canción cuando se la abre (`ui/passage.ts`).
      data-record=""
      aria-label={label}
      style={style}
      className="map-rows flex min-w-0 flex-col gap-(--gap) text-sm [grid-area:map] flat:text-[0.8125rem] desk:text-base"
    >
      {rows.map((row) => (
        <div
          key={row[0]}
          className={`min-h-0 flex-1 basis-0 gap-(--gap) ${columns ? "grid grid-cols-[repeat(var(--columns),minmax(0,1fr))]" : "flex"}`}
        >
          {row.map((index) => {
            const section = song.sections[index];
            return (
              section && (
                <Clip
                  key={section.start}
                  section={section}
                  index={index}
                  {...map}
                  wide={columns === 0}
                  low={size.height / rows.length < LOW}
                  narrow={columns > 4}
                />
              )
            );
          })}
        </div>
      ))}
    </fieldset>
  );
}

interface ClipProps extends Omit<SongMapProps, "label" | "song"> {
  section: Section;
  index: number;
  /** En fila con las demás, con el ancho de lo que dura. */
  wide: boolean;
  /** Sin lugar para la onda. */
  low: boolean;
  /** En una columna angosta. */
  narrow: boolean;
}

function Clip({ section, index, wide, low, narrow, ...map }: ClipProps) {
  const { view, position, chosen, onPick, slides } = map;
  const { name, wave, start, end, bars, endless, scene, hint } = section;
  const picked = index === chosen;
  const active = view ? index === view.section : picked;
  const queued = index === view?.queued?.section;
  // En una que no termina no hay por dónde va.
  const begun = active && !endless && (view?.mode === "playing" || view?.mode === "paused");
  const button = useProgress<HTMLButtonElement>(() =>
    active && position ? progress(start, end, position()) : 0,
  );
  const Mark = active ? (view?.repeating ? Repeat : queued && Repeat1) : queued && ArrowRight;
  const mark = Mark && (wide || !low) && (
    <Mark aria-hidden className="size-3.5 shrink-0 stroke-3 desk:size-5 desk:stroke-[2.5]" />
  );
  const shape = wide
    ? "min-w-max basis-0 px-2.5 whitespace-nowrap"
    : `size-full ${narrow ? "px-1.5 text-xs" : "px-2"}`;
  return (
    <TouchButton
      ref={button}
      means={name}
      data-tone={toneOf(section)}
      data-wide={wide || undefined}
      data-past={(view && index < view.section) || undefined}
      disabled={!onPick}
      aria-current={active ? "step" : undefined}
      style={wide ? { flexGrow: endless ? ENDLESS : bars } : undefined}
      {...{ [slides ? "onTap" : "onPress"]: () => onPick?.(index) }}
      className={`clip relative flex flex-col overflow-hidden rounded-[0.6875rem] text-left leading-[1.05]! font-semibold tracking-tight transition-colors ${shape} ${low ? "justify-center py-0.5" : "justify-between gap-1 py-[clamp(0.3125rem,var(--row)*0.14,0.75rem)]"}`}
    >
      {/* Va por encima de la aguja, para que se lea aunque le pase por al lado. */}
      <span className="relative z-1 flex min-w-0 items-center gap-1.5">
        {low && mark}
        <Name>{name}</Name>
      </span>
      {!low && endless && (
        <span className="flex min-h-0 flex-1 items-center gap-1.5 [container-type:size]">
          {mark}
          {/* Con el nombre en dos renglones no entra, y tan chico sería una mancha. */}
          <Endless aria-hidden className="h-full max-h-8 w-auto min-w-0 stroke-2 sliver:hidden" />
        </span>
      )}
      {!low && !endless && (
        <span className="flex min-h-0 flex-1 items-center gap-1.5">
          {mark}
          <span className="relative h-full min-w-0 flex-1">
            <Wave
              values={wave}
              bar={wide ? 3 : 2.4}
              gap={wide ? 2.2 : 1.9}
              played={active ? (wide ? "text-bright" : "text-dark") : undefined}
              className={`size-full ${active ? (wide ? "text-bright/50" : "text-dark/36") : "text-bright/75"}`}
            />
            {begun && wide && <Needle />}
          </span>
        </span>
      )}
      {begun && low && (wide ? <Needle /> : <Fill />)}
      {/* Al armarla, en cuáles cambia algo o hay una indicación. Tocando no hace falta: pasa solo. */}
      {(scene || hint) && chosen !== undefined && (
        <span aria-hidden className="absolute top-1 right-1 size-1.5 rounded-full bg-current" />
      )}
      {(queued || picked) && (
        <span
          aria-hidden
          className={`absolute inset-0 rounded-[inherit] border-[2.5px] ${picked ? "border-white" : `motion-safe:animate-pulse ${active && !wide ? "border-dark/60" : "border-bright"}`}`}
        />
      )}
    </TouchButton>
  );
}

/** Por dónde va. Cruza la parte de punta a punta, aunque la onda ocupe solo el medio. */
const Needle = () => (
  <span aria-hidden className="absolute inset-x-0 -inset-y-24">
    <span className="playhead block size-full border-l-[2.5px] border-white" />
  </span>
);

/** Lo mismo, donde no hay onda ni lugar para una aguja. */
const Fill = () => <span aria-hidden className="filled absolute inset-0 bg-dark/20" />;
