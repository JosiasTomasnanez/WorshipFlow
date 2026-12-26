import { Check } from "lucide-react";
import { useState } from "react";
import { LONGEST_NAME } from "../song/arrangement";
import { COLORS, type Color, toneOf, usualColor } from "../song/tone";
import { Button } from "../ui/button";
import { Sheet } from "../ui/sheet";

const USUAL = [
  "Intro",
  "Verso 1",
  "Verso 2",
  "Verso 3",
  "Verso 4",
  "Pre-coro",
  "Coro",
  "Puente",
  "Interludio",
  "Instrumental",
  "Espontáneo",
  "Final",
];

const tidy = (text: string) => text.trim().replace(/\s+/g, " ");

interface PartNameProps {
  /** Vacío si todavía no tiene. */
  name: string;
  /** Los que ya eligieron en esta canción, por el nombre de la parte. */
  colors: ReadonlyMap<string, Color>;
  /** Con el color solo si no es el que le toca por el nombre. */
  onName: (name: string, color: Color | undefined) => void;
  /** Si puede no ser una parte, qué hacer entonces. */
  onNone?: () => void;
  onClose: () => void;
}

/** Cómo se llama una parte y de qué color va. Con los nombres de siempre es un solo toque, y ya toma el suyo. */
export function PartName({ name, colors, onName, onNone, onClose }: PartNameProps) {
  const [other, setOther] = useState(name);
  /** El que tocaron ahora. Vale también para un nombre de los de siempre. */
  const [picked, setPicked] = useState<Color | null>(null);
  const shown = picked ?? colors.get(tidy(other)) ?? colors.get(name) ?? usualColor(tidy(other));
  return (
    <Sheet
      title="Nombre de la parte"
      {...(name && { detail: `Ahora se llama ${name}.` })}
      onClose={onClose}
    >
      {(close) => {
        const choose = (chosen: string, color: Color) => {
          onName(chosen, color === usualColor(chosen) ? undefined : color);
          close();
        };
        return (
          <>
            <fieldset aria-label="Nombres de siempre" className="grid grid-cols-3 gap-2">
              {USUAL.map((usual) => (
                <button
                  key={usual}
                  type="button"
                  data-tone={toneOf({ name: usual, color: colors.get(usual) })}
                  aria-current={usual === name || undefined}
                  onClick={() => choose(usual, picked ?? colors.get(usual) ?? usualColor(usual))}
                  className="clip min-h-13 rounded-xl px-1.5 leading-tight font-semibold tracking-tight max-[380px]:text-sm"
                >
                  {usual}
                </button>
              ))}
            </fieldset>
            {/* Con el color elegido, para ver cómo queda antes de aceptar. */}
            <form
              data-tone={shown}
              onSubmit={(event) => {
                event.preventDefault();
                choose(tidy(other), shown);
              }}
            >
              <label className="block font-semibold">
                Otro nombre
                <input
                  value={other}
                  maxLength={LONGEST_NAME}
                  autoComplete="off"
                  enterKeyHint="done"
                  onChange={(event) => setOther(event.target.value)}
                  onFocus={(event) => event.target.select()}
                  className="mt-2 block h-13 w-full rounded-xl bg-deep px-4 text-lg font-medium inset-ring inset-ring-line select-text"
                />
              </label>
              <fieldset className="mt-5">
                <legend className="font-semibold">Color</legend>
                <p className="text-sm text-soft">Las que se llaman igual van todas del mismo.</p>
                <div className="mt-2 grid grid-cols-6 gap-1.5">
                  {(Object.keys(COLORS) as Color[]).map((color) => (
                    <button
                      key={color}
                      type="button"
                      data-tone={color}
                      aria-label={COLORS[color]}
                      aria-pressed={color === shown}
                      onClick={() => setPicked(color)}
                      className="group grid h-11 place-items-center rounded-xl border-2 border-transparent p-1 aria-pressed:border-white"
                    >
                      <span className="grid size-full place-items-center rounded-[0.4375rem] bg-bright text-dark">
                        <Check
                          aria-hidden
                          className="size-5 stroke-3 opacity-0 group-aria-pressed:opacity-100"
                        />
                      </span>
                    </button>
                  ))}
                </div>
              </fieldset>
              <Button type="submit" main disabled={!tidy(other)} className="mt-5 w-full">
                Listo
              </Button>
            </form>
            {onNone && (
              <Button
                onClick={() => {
                  onNone();
                  close();
                }}
                className="w-full"
              >
                No es una parte
              </Button>
            )}
          </>
        );
      }}
    </Sheet>
  );
}
