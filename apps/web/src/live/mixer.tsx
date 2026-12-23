import { TriangleAlert } from "lucide-react";
import { type CSSProperties, type ReactNode, useMemo, useState } from "react";
import { Fader } from "../ui/fader";
import { Meter } from "../ui/meter";
import { Name } from "../ui/name";
import { Segments } from "../ui/segments";
import { TouchButton } from "../ui/touch-button";
import { useSize } from "../ui/use-size";
import { stripWidth } from "./layout";
import {
  alone,
  type Channel,
  change,
  heard,
  isClickApart,
  LOUDEST,
  levels,
  type Mix,
  setClickApart,
  sides,
  toggleSide,
  withoutSolo,
} from "./mix";
import type { Stage } from "./stage";

interface MixerProps {
  mix: Mix;
  onChange: (mix: Mix) => void;
  stage: Stage | null;
  /** Pistas que no se pudieron leer, enteras o en parte. */
  unreadable: readonly number[];
  /** Cómo se arregla. */
  remedy: string;
}

/** La consola: qué se escucha, cuánto y de qué lado. */
export function Mixer({ mix, onChange, stage, unreadable, remedy }: MixerProps) {
  const [each, setEach] = useState(false);
  const [list, { width, height }] = useSize<HTMLUListElement>();
  const own = mix.groups.filter((group) => group.stems.length === 0);
  const families = mix.groups.filter((group) => group.stems.length > 0);
  const channels = each ? [...own, ...mix.tracks] : mix.groups;
  const room = stripWidth(width, height, channels.length);
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-2.5 overflow-y-auto overscroll-contain p-2.5 scrollbar-none *:shrink-0 flat:gap-2 flat:p-2 tight:gap-2 tight:p-2 desk:gap-4 desk:p-4">
      <div className="flex gap-2">
        <Sides mix={mix} onChange={onChange} />
        {mix.tracks.length > families.length && (
          <Segments
            label="Qué se ve"
            options={[
              { value: "groups", name: "Grupos" },
              { value: "tracks", name: "Pistas" },
            ]}
            value={each ? "tracks" : "groups"}
            onChange={(value) => setEach(value === "tracks")}
            className="flat:*:min-h-7 tiny:*:min-h-7"
          />
        )}
      </div>
      {unreadable.length > 0 && <Unreadable mix={mix} stems={unreadable} remedy={remedy} />}
      {/* Más baja no se puede usar: si no entra, se desliza. */}
      <div className="flex min-h-27 flex-1 basis-0 gap-2">
        <ul
          ref={list}
          style={{ "--strip": `${room ?? 0}px` } as CSSProperties}
          className="flex min-w-0 flex-1 gap-1.5 overflow-x-auto overscroll-contain rounded-xl scrollbar-none"
        >
          {channels.map((channel) => (
            <li key={channel.id} className="strip-box min-w-(--strip) flex-1 basis-0">
              <ChannelStrip channel={channel} stage={stage} mix={mix} onChange={onChange} />
            </li>
          ))}
        </ul>
        <div className="strip-box w-16 shrink-0 desk:w-24">
          <Strip
            name="Master"
            value={mix.master}
            home={1}
            onLevel={(master) => onChange({ ...mix, master })}
            levels={[() => stage?.outputLevel(0) ?? 0, () => stage?.outputLevel(1) ?? 0]}
            className="bg-white/8"
          />
        </div>
      </div>
    </div>
  );
}

interface UnreadableProps extends Pick<MixerProps, "mix" | "remedy"> {
  stems: readonly number[];
}

/** El resto sigue sonando: alcanza con saber qué falta y que tiene arreglo. */
function Unreadable({ mix, stems, remedy }: UnreadableProps) {
  const missing = mix.tracks.filter((track) => track.stems.some((stem) => stems.includes(stem)));
  const names = missing.map(({ name }) => name).join(", ");
  return (
    <p data-tone="careful" role="alert" className="flex items-center gap-2 text-sm leading-tight">
      <TriangleAlert aria-hidden className="size-4 shrink-0 text-bright" />
      {`${names}: no se pudo leer ${missing.length === 1 ? "entera" : "todo"}. ${remedy}`}
    </p>
  );
}

/**
 * Reparte los lados de una vez. Si algo quedó solo ocupa su lugar: es fácil olvidarse, y con la banda
 * tocando lo único que se nota es que falta todo lo demás.
 */
function Sides({ mix, onChange }: Pick<MixerProps, "mix" | "onChange">) {
  const shape =
    "flex min-h-11 min-w-0 flex-1 flex-col items-center justify-center gap-x-3 gap-y-0.5 rounded-xl px-2 text-sm leading-tight font-semibold flat:min-h-9 tiny:min-h-9 sm:flex-row desk:flex-none desk:px-6";
  const detail =
    "font-mono text-[0.6875rem] leading-tight font-medium tracking-tight whitespace-nowrap opacity-75 sm:text-xs";
  const solo = alone(mix);
  if (solo.length > 0) {
    const names =
      solo.length > 2 ? `${solo.length} canales` : solo.map(({ name }) => name).join(" y ");
    return (
      <TouchButton
        means="solo"
        data-tone="careful"
        onTap={() => onChange(withoutSolo(mix))}
        className={`key-lit ${shape}`}
      >
        <span className="max-w-full truncate">{`Suena solo ${names}`}</span>
        <span className={detail}>Oír todo</span>
      </TouchButton>
    );
  }
  const apart = isClickApart(mix);
  return (
    <TouchButton
      means={`lados ${apart}`}
      aria-label="Click a la izquierda, banda a la derecha"
      aria-pressed={apart}
      onTap={() => onChange(setClickApart(mix, !apart))}
      className={`key aria-pressed:key-lit ${shape}`}
    >
      Auto Pan
      <span className={detail}>Click I · Banda D</span>
    </TouchButton>
  );
}

interface ChannelStripProps {
  channel: Channel;
  stage: Stage | null;
  mix: Mix;
  onChange: (mix: Mix) => void;
}

/** Un canal de la mezcla. También lo usa la vista de los pads, para el suyo. */
export function ChannelStrip({ channel, stage, mix, onChange }: ChannelStripProps) {
  const { id, name, level, route, muted, solo } = channel;
  const set = (changes: Partial<Channel>) => onChange(change(mix, id, changes));
  const on = sides(channel);
  const sounds = useMemo(() => {
    const stems = mix.tracks.flatMap((track) => track.stems);
    return heard(levels(mix, Math.max(0, ...stems) + 1), channel);
  }, [mix, channel]);
  return (
    <Strip
      name={name}
      value={level}
      home={id === "click" || id === "pad" ? 0.85 : 1}
      onLevel={(next) => set({ level: next })}
      levels={[() => stage?.level(channel) ?? 0]}
      dim={sounds === "none"}
      className="bg-raised/70"
      top={
        <>
          <Lamp
            label={`${name} a la izquierda`}
            on={on.left}
            onTap={() => set({ route: toggleSide(route, "left") })}
          >
            I
          </Lamp>
          <Lamp
            label={`${name} a la derecha`}
            on={on.right}
            onTap={() => set({ route: toggleSide(route, "right") })}
          >
            D
          </Lamp>
        </>
      }
      bottom={
        <>
          <Lamp
            label={
              sounds === "some" ? `Silenciar ${name}: ya hay algo callado` : `Silenciar ${name}`
            }
            tone="no"
            on={muted}
            partly={sounds === "some"}
            onTap={() => set({ muted: !muted })}
          >
            M
          </Lamp>
          <Lamp label={`${name} solo`} tone="careful" on={solo} onTap={() => set({ solo: !solo })}>
            S
          </Lamp>
        </>
      }
    />
  );
}

interface StripProps {
  name: string;
  value: number;
  home: number;
  onLevel: (value: number) => void;
  levels: readonly (() => number)[];
  top?: ReactNode;
  bottom?: ReactNode;
  dim?: boolean;
  className: string;
}

/** De a dos arriba y abajo de la perilla. Si falta alto, los cuatro al costado: en fila o de a dos. */
const LAMPS =
  "grid h-8 grid-cols-2 gap-1.5 desk:h-9 beside:col-start-2 beside:h-auto! beside:grid-cols-1 beside:empty:hidden squat:grid-cols-2 squat:gap-1";

function Strip(props: StripProps) {
  const { name, value, home, onLevel, levels, top, bottom, dim, className } = props;
  return (
    <div
      className={`grid min-h-0 w-full grid-rows-[auto_minmax(0,1fr)_auto_auto_auto] gap-2 rounded-xl p-1.5 beside:grid-cols-[minmax(0,1fr)_1.75rem] beside:grid-rows-[minmax(0,1fr)_minmax(0,1fr)_auto] beside:gap-x-1 beside:p-1 desk:beside:grid-cols-[minmax(0,1fr)_2.25rem] squat:grid-cols-[minmax(0,1fr)_3.75rem] squat:gap-y-1 ${className}`}
    >
      <div className={`${LAMPS} beside:row-start-1`}>{top}</div>
      <div
        className={`relative flex min-h-0 transition-opacity beside:col-start-1 beside:row-span-2 beside:row-start-1 beside:pr-1.5 ${top ? "" : "beside:col-end-3"} ${dim ? "opacity-35" : ""}`}
      >
        <Fader label={name} value={value} max={LOUDEST} home={home} onChange={onLevel} />
        <span className="pointer-events-none absolute inset-y-[15px] right-0 flex gap-0.5">
          {levels.map((level, side) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: los lados no cambian de lugar.
            <Meter key={side} level={level} upright className="w-1" />
          ))}
        </span>
      </div>
      <span
        aria-hidden
        className="text-center font-mono text-xs leading-none text-soft tabular-nums beside:hidden"
      >
        {Math.round(value * 100)}
      </span>
      <div className={`${LAMPS} beside:row-start-2`}>{bottom}</div>
      <span className="-mx-1 grid h-[2.3em] place-items-center text-center text-[0.6875rem] leading-[1.15] font-semibold tracking-tight beside:col-span-2 desk:text-xs">
        <Name>{name}</Name>
      </span>
    </div>
  );
}

interface LampProps {
  label: string;
  on: boolean;
  onTap: () => void;
  tone?: string;
  /** Prendido a medias: le pasa a una parte de lo que maneja. */
  partly?: boolean;
  children: string;
}

/**
 * Un botoncito que se enciende. Los de los lados, apenas: están casi siempre prendidos. Se toca también
 * un poco afuera, hasta la mitad de lo que hay entre uno y otro.
 */
const Lamp = ({ label, on, onTap, tone, partly, children }: LampProps) => (
  <TouchButton
    means={`${label} ${on}`}
    data-tone={tone}
    aria-label={label}
    aria-pressed={on}
    onTap={onTap}
    className={`relative rounded-lg bg-white/6 text-xs font-bold text-soft/90 transition-colors before:absolute before:-inset-x-0.75 before:-inset-y-1.5 desk:text-sm beside:before:-inset-x-1.5 beside:before:-inset-y-0.75 ${tone ? "aria-pressed:bg-bright aria-pressed:text-dark" : "aria-pressed:bg-white/22 aria-pressed:text-ink"} ${partly && !on ? "text-bright! inset-ring-2 inset-ring-bright/70" : ""}`}
  >
    {children}
  </TouchButton>
);
