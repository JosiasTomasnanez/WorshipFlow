import { X } from "lucide-react";
import { useEffect, useRef } from "react";
import { LEFT, RIGHT, STEREO } from "../audio/deck";
import type { Route } from "../audio/protocol";
import { type Notation, spell } from "../song/chords";
import type { Channel } from "./stage";

const SIDES: readonly [label: string, detail: string, route: Route][] = [
  ["Izq.", "solo a la izquierda", LEFT],
  ["Los dos", "por los dos lados", STEREO],
  ["Der.", "solo a la derecha", RIGHT],
];

/** Lo que más se usa, de un toque. Dice qué sale por cada lado del cable. */
const LAYOUTS: readonly {
  name: string;
  left: string;
  right: string;
  route: (id: string) => Route;
}[] = [
  { name: "Todo por los dos lados", left: "Todo", right: "Todo", route: () => STEREO },
  {
    name: "Click a la izquierda, banda a la derecha",
    left: "Click",
    right: "Banda",
    route: (id) => (id === "click" ? LEFT : RIGHT),
  },
];

const same = (a: Route, b: Route) => a.left === b.left && a.right === b.right;

interface SoundPanelProps {
  channels: readonly Channel[];
  onChange: (channels: Channel[]) => void;
  notation: Notation;
  onNotation: (notation: Notation) => void;
  onClose: () => void;
}

/** Qué se escucha, cuánto y de qué lado. */
export function SoundPanel(props: SoundPanelProps) {
  const { channels, onChange, notation, onNotation, onClose } = props;
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    dialog.current?.showModal();
    // El foco va al panel entero: si no, Safari recuadra el botón de cerrar.
    dialog.current?.focus();
  }, []);

  const change = (id: string, changes: Partial<Channel>) =>
    onChange(channels.map((channel) => (channel.id === id ? { ...channel, ...changes } : channel)));

  return (
    <dialog
      ref={dialog}
      tabIndex={-1}
      onClose={onClose}
      onClick={(event) => event.target === dialog.current && dialog.current.close()}
      onKeyDown={(event) => event.stopPropagation()}
      aria-label="Sonido"
      className="m-0 mt-auto max-h-[92dvh] w-full max-w-none overflow-y-auto rounded-t-3xl bg-ground text-ink outline-none backdrop:bg-black/60 sm:mt-0 sm:ml-auto sm:h-dvh sm:max-h-none sm:max-w-md sm:rounded-none"
    >
      <div className="screen-pad space-y-6">
        <header className="flex items-center justify-between">
          <h2 className="text-2xl font-bold">Sonido</h2>
          <button
            type="button"
            aria-label="Cerrar"
            onClick={() => dialog.current?.close()}
            className="-mr-2 grid size-12 place-items-center rounded-xl"
          >
            <X aria-hidden className="size-7" />
          </button>
        </header>

        <div className="grid grid-cols-2 gap-3">
          {LAYOUTS.map(({ name, left, right, route }) => (
            <button
              key={name}
              type="button"
              aria-label={name}
              aria-pressed={channels.every((channel) => same(channel.route, route(channel.id)))}
              onClick={() =>
                onChange(channels.map((channel) => ({ ...channel, route: route(channel.id) })))
              }
              className="grid min-h-18 grid-cols-2 items-center divide-x divide-current/25 rounded-2xl bg-raised font-semibold aria-pressed:bg-bright aria-pressed:text-ground"
            >
              {[
                ["Izq.", left],
                ["Der.", right],
              ].map(([side, what]) => (
                <span key={side}>
                  <span className="block text-sm font-normal opacity-80">{side}</span>
                  {what}
                </span>
              ))}
            </button>
          ))}
        </div>

        <ul className="space-y-4">
          {channels.map(({ id, name, gain, route: chosen }) => (
            <li key={id} className="grid grid-cols-[1fr_auto] items-center gap-x-4">
              <label htmlFor={`gain-${id}`} className="font-semibold">
                {name}
              </label>
              <div className="flex rounded-xl bg-raised p-1">
                {SIDES.map(([label, detail, side]) => (
                  <button
                    key={label}
                    type="button"
                    aria-label={`${name} ${detail}`}
                    aria-pressed={same(chosen, side)}
                    onClick={() => change(id, { route: side })}
                    className="min-h-10 rounded-lg px-3 text-sm font-semibold text-soft aria-pressed:bg-bright aria-pressed:text-ground"
                  >
                    {label}
                  </button>
                ))}
              </div>
              <input
                id={`gain-${id}`}
                type="range"
                min={0}
                max={1.2}
                step={0.01}
                value={gain}
                onChange={(event) => change(id, { gain: event.target.valueAsNumber })}
                className="col-span-2 h-11 w-full accent-bright"
              />
            </li>
          ))}
        </ul>

        <fieldset>
          <legend className="mb-2 font-semibold">Acordes</legend>
          <div className="flex rounded-xl bg-raised p-1">
            {(["letters", "latin"] as const).map((option) => (
              <button
                key={option}
                type="button"
                aria-pressed={notation === option}
                onClick={() => onNotation(option)}
                className="min-h-11 flex-1 rounded-lg font-semibold text-soft aria-pressed:bg-bright aria-pressed:text-ground"
              >
                {["C", "D", "E"].map((chord) => spell(chord, option)).join(" ")}
              </button>
            ))}
          </div>
        </fieldset>
      </div>
    </dialog>
  );
}
