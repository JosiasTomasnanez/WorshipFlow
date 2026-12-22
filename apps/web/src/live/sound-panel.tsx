import { X } from "lucide-react";
import { useEffect, useRef } from "react";
import { LEFT, RIGHT, STEREO } from "../audio/deck";
import type { Route } from "../audio/protocol";
import { type Notation, spell } from "../song/chords";
import { Button } from "../ui/button";
import type { Channel } from "./stage";

const SIDES: readonly [label: string, detail: string, route: Route][] = [
  ["Izq.", "solo a la izquierda", LEFT],
  ["Los dos", "por los dos lados", STEREO],
  ["Der.", "solo a la derecha", RIGHT],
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
  useEffect(() => dialog.current?.showModal(), []);

  const change = (id: string, changes: Partial<Channel>) =>
    onChange(channels.map((channel) => (channel.id === id ? { ...channel, ...changes } : channel)));
  const route = (choose: (channel: Channel) => Route) =>
    onChange(channels.map((channel) => ({ ...channel, route: choose(channel) })));

  return (
    <dialog
      ref={dialog}
      onClose={onClose}
      onClick={(event) => event.target === dialog.current && dialog.current.close()}
      onKeyDown={(event) => event.stopPropagation()}
      aria-label="Sonido"
      className="m-0 mt-auto max-h-[92dvh] w-full max-w-none overflow-y-auto rounded-t-3xl bg-ground text-ink backdrop:bg-black/60 sm:mt-0 sm:ml-auto sm:h-dvh sm:max-h-none sm:max-w-md sm:rounded-none"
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

        <div className="grid gap-3">
          <Button onClick={() => route(({ id }) => (id === "click" ? LEFT : RIGHT))}>
            Click a la izquierda, banda a la derecha
          </Button>
          <Button onClick={() => route(() => STEREO)}>Todo por los dos lados</Button>
        </div>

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
