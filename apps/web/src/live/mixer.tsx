import { CircleQuestionMark, TriangleAlert } from "lucide-react";
import { type CSSProperties, type ReactNode, useMemo, useState } from "react";
import type { Section } from "../song/demo";
import type { Scene } from "../song/scene";
import { Fader } from "../ui/fader";
import { PeakMeter } from "../ui/meter";
import { Name } from "../ui/name";
import { Segments } from "../ui/segments";
import { TouchButton } from "../ui/touch-button";
import { useSize } from "../ui/use-size";
import { stripWidth } from "./layout";
import type { Meters } from "./meters";
import {
  alone,
  type Channel,
  change,
  heard,
  isClickApart,
  isSpreadOut,
  LOUDEST,
  levels,
  type Mix,
  setClickApart,
  sides,
  stemOf,
  toggleSide,
  withoutSolo,
} from "./mix";
import { MixHelp } from "./mix-help";
import { OutputsSheet } from "./outputs-sheet";
import { pairOf } from "./spread";

interface MixerProps {
  /** La parte en la que están. */
  section: Section;
  mix: Mix;
  onChange: (mix: Mix) => void;
  stage: Meters | null;
  /** Pistas que no se pudieron leer, enteras o en parte. */
  unreadable: readonly number[];
  /** Cómo se arregla. */
  remedy: string;
}

/** La consola: qué se escucha, cuánto y de qué lado. */
export function Mixer(props: MixerProps) {
  const { section, mix, onChange, stage, unreadable, remedy } = props;
  const [each, setEach] = useState(false);
  const [help, setHelp] = useState(false);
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
              { value: "tracks", name: "De a uno" },
            ]}
            value={each ? "tracks" : "groups"}
            onChange={(value) => setEach(value === "tracks")}
            className="shrink-0 *:flex-auto *:px-2 *:whitespace-nowrap desk:*:px-4 flat:*:min-h-7 tiny:*:min-h-7"
          />
        )}
        <TouchButton
          means="ayuda"
          aria-label="Qué hace cada cosa"
          aria-haspopup="dialog"
          onTap={() => setHelp(true)}
          className="key grid min-h-9 w-9 shrink-0 place-items-center rounded-xl text-soft max-[350px]:hidden tall:w-11 desk:w-11"
        >
          <CircleQuestionMark aria-hidden className="size-5" />
        </TouchButton>
      </div>
      {help && <MixHelp onClose={() => setHelp(false)} />}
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
              <ChannelStrip
                channel={channel}
                stage={stage}
                mix={mix}
                onChange={onChange}
                changes={mix.scenes ? changesOf(mix, channel, section.scene) : undefined}
              />
            </li>
          ))}
        </ul>
        <div className="strip-box w-16 shrink-0 desk:w-24">
          <Strip
            name="Master"
            value={mix.master}
            home={1}
            onLevel={(master) => onChange({ ...mix, master })}
            level={(side) => stage?.outputLevel(side) ?? 0}
            className="bg-white/8"
          />
        </div>
      </div>
    </div>
  );
}

/** Si en esta parte suena distinto de lo que dice la perilla, o directamente no se oye. */
function changesOf({ tracks }: Mix, { stems }: Channel, scene: Scene | undefined) {
  const own = tracks.filter((track) => stems.includes(track.stems[0] as number));
  const gains = own.map((track) => scene?.tracks?.[stemOf(track)] ?? 1);
  if (gains.every((gain) => gain === 1)) return undefined;
  return gains.every((gain) => gain === 0) ? "gone" : "other";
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
    "flex min-h-11 min-w-0 flex-1 flex-col items-center justify-center gap-x-3 gap-y-0.5 rounded-xl px-2 text-sm leading-tight font-semibold flat:min-h-9 tiny:min-h-9 tall:flex-row desk:flex-none desk:flex-row desk:px-6";
  const detail =
    "text-[0.6875rem] leading-tight font-medium whitespace-nowrap opacity-75 tall:text-sm desk:text-sm";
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
        <span className="max-w-full truncate">{`Solo: ${names}`}</span>
        <span className={detail}>Oír todo</span>
      </TouchButton>
    );
  }
  if (isSpreadOut(mix)) return <Outputs mix={mix} onChange={onChange} className={shape} />;
  const apart = isClickApart(mix);
  return (
    <TouchButton
      means={`lados ${apart}`}
      aria-label="Click a la izquierda, banda a la derecha"
      aria-pressed={apart}
      onTap={() => onChange(setClickApart(mix, !apart))}
      className={`key aria-pressed:key-lit ${shape}`}
    >
      <span className="max-w-full truncate">Click aparte</span>
      <span className={detail}>a la izquierda</span>
    </TouchButton>
  );
}

/** Con una consola de muchos canales no hay lados: cada cosa sale por el suyo. */
export function Outputs({
  mix,
  onChange,
  className,
}: Pick<MixerProps, "mix" | "onChange"> & { className: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <TouchButton
        means="salidas"
        aria-haspopup="dialog"
        onTap={() => setOpen(true)}
        className={`key ${className}`}
      >
        <span className="max-w-full truncate">Salidas</span>
        <span className="text-[0.6875rem] leading-tight font-medium whitespace-nowrap opacity-75 tall:text-sm desk:text-sm">
          {`${mix.outputs} canales`}
        </span>
      </TouchButton>
      {open && <OutputsSheet mix={mix} onChange={onChange} onClose={() => setOpen(false)} />}
    </>
  );
}

interface ChannelStripProps {
  channel: Channel;
  stage: Meters | null;
  mix: Mix;
  onChange: (mix: Mix) => void;
  /** Lo que le pasa solo mientras dure esta parte. */
  changes?: "gone" | "other" | undefined;
}

/** Un canal de la mezcla. También lo usa la vista de los pads, para el suyo. */
export function ChannelStrip({ channel, stage, mix, onChange, changes }: ChannelStripProps) {
  const { id, name, level, route, muted, solo, original } = channel;
  const set = (changes: Partial<Channel>) => onChange(change(mix, id, changes));
  const on = sides(channel);
  const first = isSpreadOut(mix) ? pairOf(route) + 1 : null;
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
      level={(side) => stage?.level(channel, side) ?? 0}
      dim={changes === "gone" || sounds === "none"}
      className={`bg-raised/70 ${changes ? "inset-ring-2 inset-ring-bright/70" : ""}`}
      // Sale por donde sale el click: no hay lado que elegir.
      top={
        original ? null : (
          <>
            <Lamp
              label={first ? `${name} por el canal ${first}` : `${name} a la izquierda`}
              on={on.left}
              onTap={() => set({ route: toggleSide(route, "left") })}
            >
              {`${first ?? "I"}`}
            </Lamp>
            <Lamp
              label={first ? `${name} por el canal ${first + 1}` : `${name} a la derecha`}
              on={on.right}
              onTap={() => set({ route: toggleSide(route, "right") })}
            >
              {`${first ? first + 1 : "D"}`}
            </Lamp>
          </>
        )
      }
      bottom={
        original ? (
          <Lamp
            wide
            label={`Oír ${name}`}
            tone="careful"
            on={solo}
            onTap={() => set({ solo: !solo })}
          >
            Oír
          </Lamp>
        ) : (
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
            <Lamp
              label={`${name} solo`}
              tone="careful"
              on={solo}
              onTap={() => set({ solo: !solo })}
            >
              S
            </Lamp>
          </>
        )
      }
    />
  );
}

interface StripProps {
  name: string;
  value: number;
  home: number;
  onLevel: (value: number) => void;
  /** Lo que está saliendo por cada lado. */
  level: (side: 0 | 1) => number;
  top?: ReactNode;
  bottom?: ReactNode;
  dim?: boolean;
  className: string;
}

/** De a dos arriba y abajo de la perilla. Si falta alto, los cuatro al costado: en fila o de a dos. */
const LAMPS =
  "grid h-8 grid-cols-2 gap-1.5 desk:h-9 beside:col-start-2 beside:h-auto! beside:grid-cols-1 beside:empty:hidden squat:grid-cols-2 squat:gap-1";

/** Pegado a la perilla, sin salirse de una tira angosta. */
const METER =
  "absolute inset-y-[15px] w-(--bar) [--bar:6px] [--beside-knob:min(100%-var(--bar),50%+1.25rem)] beside:[--bar:4px]";

function Strip(props: StripProps) {
  const { name, value, home, onLevel, level, top, bottom, dim, className } = props;
  return (
    <div
      className={`grid min-h-0 w-full grid-rows-[auto_minmax(0,1fr)_auto_auto_auto] gap-2 rounded-xl p-1.5 beside:grid-cols-[minmax(0,1fr)_1.75rem] beside:grid-rows-[minmax(0,1fr)_minmax(0,1fr)_auto] beside:gap-x-1 beside:p-1 desk:beside:grid-cols-[minmax(0,1fr)_1.875rem] squat:grid-cols-[minmax(0,1fr)_3.75rem] squat:gap-y-1 ${className}`}
    >
      <div className={`${LAMPS} beside:row-start-1`}>{top}</div>
      <div
        className={`relative flex min-h-0 transition-opacity beside:col-start-1 beside:row-span-2 beside:row-start-1 ${top || bottom ? "" : "beside:col-end-3"} ${dim ? "opacity-35" : ""}`}
      >
        <Fader label={name} value={value} max={LOUDEST} home={home} onChange={onLevel} />
        {/* Cada lado de la salida, a su lado de la perilla. */}
        <PeakMeter level={() => level(0)} className={`right-(--beside-knob) ${METER}`} />
        <PeakMeter level={() => level(1)} className={`left-(--beside-knob) ${METER}`} />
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
  /** Ocupa el lugar de dos. */
  wide?: boolean;
  children: string;
}

/**
 * Un botoncito que se enciende. Los de los lados, apenas: están casi siempre prendidos. Se toca también
 * un poco afuera, hasta la mitad de lo que hay entre uno y otro.
 */
const Lamp = ({ label, on, onTap, tone, partly, wide, children }: LampProps) => (
  <TouchButton
    means={`${label} ${on}`}
    data-tone={tone}
    aria-label={label}
    aria-pressed={on}
    onTap={onTap}
    className={`relative rounded-lg bg-white/6 text-xs font-bold text-soft/90 transition-colors before:absolute before:-inset-x-0.75 before:-inset-y-1.5 desk:text-sm beside:before:-inset-x-1.5 beside:before:-inset-y-0.75 ${tone ? "aria-pressed:bg-bright aria-pressed:text-dark" : "aria-pressed:bg-white/22 aria-pressed:text-ink"} ${partly && !on ? "text-bright! inset-ring-2 inset-ring-bright/70" : ""} ${wide ? "col-span-full" : ""}`}
  >
    {children}
  </TouchButton>
);
