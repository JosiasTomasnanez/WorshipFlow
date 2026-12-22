import { type CSSProperties, type ReactNode, useState } from "react";
import { LEFT, RIGHT, STEREO } from "../audio/deck";
import type { Route } from "../audio/protocol";
import { Fader } from "../ui/fader";
import { Meter } from "../ui/meter";
import { Name } from "../ui/name";
import { Segments } from "../ui/segments";
import { useSize } from "../ui/use-size";
import { stripWidth } from "./layout";
import {
  arrange,
  type Channel,
  change,
  isArranged,
  isGuide,
  LOUDEST,
  type Mix,
  sides,
  toggleSide,
} from "./mix";
import type { Stage } from "./stage";

/** Lo que más se usa con un solo cable: quien toca oye el click y la iglesia no. */
const apart = (id: string): Route => (isGuide(id) ? LEFT : RIGHT);
const together = (): Route => STEREO;

interface MixerProps {
  mix: Mix;
  onChange: (mix: Mix) => void;
  stage: Stage | null;
}

/** La consola: qué se escucha, cuánto y de qué lado. */
export function Mixer({ mix, onChange, stage }: MixerProps) {
  const [each, setEach] = useState(false);
  const [list, { width }] = useSize<HTMLUListElement>();
  const own = mix.groups.filter((group) => group.stems.length === 0);
  const families = mix.groups.filter((group) => group.stems.length > 0);
  const channels = each ? [...own, ...mix.tracks] : mix.groups;
  const panned = isArranged(mix, apart);
  const strip = { "--strip": `${stripWidth(width, channels.length) ?? 0}px` } as CSSProperties;
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-2.5 p-2.5 flat:gap-2 flat:p-2 tight:gap-2 tight:p-2 desk:gap-4 desk:p-4">
      <div className="flex gap-2">
        <button
          type="button"
          aria-label="Click a la izquierda, banda a la derecha"
          aria-pressed={panned}
          onClick={() => onChange(arrange(mix, panned ? together : apart))}
          className="key flex min-h-11 flex-1 flex-col items-center justify-center gap-x-3 gap-y-0.5 rounded-xl px-2 text-sm leading-tight font-semibold aria-pressed:key-lit flat:min-h-9 tiny:min-h-9 sm:flex-row desk:flex-none desk:px-6"
        >
          Auto Pan
          <span className="font-mono text-[0.6875rem] leading-tight font-medium tracking-tight whitespace-nowrap opacity-75 sm:text-xs">
            Click I · Banda D
          </span>
        </button>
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
      <div className="flex min-h-0 flex-1 gap-2">
        <ul
          ref={list}
          style={strip}
          className="flex min-w-0 flex-1 gap-1.5 overflow-x-auto overscroll-contain rounded-xl scrollbar-none"
        >
          {channels.map((channel) => (
            <li key={channel.id} className="flex min-w-(--strip) flex-1 basis-0">
              <ChannelStrip channel={channel} stage={stage} mix={mix} onChange={onChange} />
            </li>
          ))}
        </ul>
        <Strip
          name="Master"
          value={mix.master}
          home={1}
          onLevel={(master) => onChange({ ...mix, master })}
          levels={[() => stage?.outputLevel(0) ?? 0, () => stage?.outputLevel(1) ?? 0]}
          className="w-16 shrink-0 bg-white/8 desk:w-24"
        />
      </div>
    </div>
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
  const own = id === "click" || id === "pad";
  return (
    <Strip
      name={name}
      value={level}
      home={own ? 0.85 : 1}
      onLevel={(next) => set({ level: next })}
      levels={[() => stage?.level(channel) ?? 0]}
      dim={muted}
      className="w-full bg-raised/70"
      top={
        <>
          <Lamp
            label={`${name} a la izquierda`}
            on={on.left}
            onClick={() => set({ route: toggleSide(route, "left") })}
          >
            I
          </Lamp>
          <Lamp
            label={`${name} a la derecha`}
            on={on.right}
            onClick={() => set({ route: toggleSide(route, "right") })}
          >
            D
          </Lamp>
        </>
      }
      bottom={
        <>
          <Lamp
            label={`Silenciar ${name}`}
            tone="no"
            on={muted}
            onClick={() => set({ muted: !muted })}
          >
            M
          </Lamp>
          <Lamp
            label={`${name} solo`}
            tone="careful"
            on={solo}
            onClick={() => set({ solo: !solo })}
          >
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

/** De a dos arriba y abajo de la perilla. Si falta alto, los cuatro al costado. */
const LAMPS =
  "grid h-8 grid-cols-2 gap-1 low:col-start-2 low:h-auto low:grid-cols-1 low:empty:hidden desk:h-9";

function Strip(props: StripProps) {
  const { name, value, home, onLevel, levels, top, bottom, dim, className } = props;
  return (
    <div
      className={`grid min-h-0 grid-rows-[auto_minmax(0,1fr)_auto_auto_auto] gap-2 rounded-xl p-1.5 low:grid-cols-[minmax(0,1fr)_1.375rem] low:grid-rows-[1fr_1fr_auto] low:gap-1 low:p-1 ${className}`}
    >
      <div className={`${LAMPS} low:row-start-1`}>{top}</div>
      <div
        className={`relative flex min-h-0 transition-opacity low:col-start-1 low:row-span-2 low:row-start-1 low:pr-1.5 ${top ? "" : "low:col-end-3"} ${dim ? "opacity-35" : ""}`}
      >
        <Fader label={name} value={value} max={LOUDEST} home={home} onChange={onLevel} />
        <span className="absolute inset-y-[15px] right-0 flex gap-0.5">
          {levels.map((level, side) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: los lados no cambian de lugar.
            <Meter key={side} level={level} upright className="w-1" />
          ))}
        </span>
      </div>
      <span
        aria-hidden
        className="text-center font-mono text-xs leading-none text-soft tabular-nums low:hidden"
      >
        {Math.round(value * 100)}
      </span>
      <div className={`${LAMPS} low:row-start-2`}>{bottom}</div>
      <span className="-mx-1 grid h-[2.3em] place-items-center text-center text-[0.6875rem] leading-[1.15] font-semibold tracking-tight low:col-span-2 desk:text-xs">
        <Name className="max-w-full">{name}</Name>
      </span>
    </div>
  );
}

interface LampProps {
  label: string;
  on: boolean;
  onClick: () => void;
  tone?: string;
  children: string;
}

/** Un botoncito que se enciende. Los de los lados, apenas: están casi siempre prendidos. */
const Lamp = ({ label, on, onClick, tone, children }: LampProps) => (
  <button
    type="button"
    data-tone={tone}
    aria-label={label}
    aria-pressed={on}
    onClick={onClick}
    className={`rounded-lg bg-white/6 text-xs font-bold text-soft/90 transition-colors desk:text-sm ${tone ? "aria-pressed:bg-bright aria-pressed:text-dark" : "aria-pressed:bg-white/22 aria-pressed:text-ink"}`}
  >
    {children}
  </button>
);
