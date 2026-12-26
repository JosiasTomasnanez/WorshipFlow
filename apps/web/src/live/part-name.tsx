import { useState } from "react";
import { kindOf, LONGEST_NAME } from "../song/arrangement";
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

interface PartNameProps {
  /** Vacío si todavía no tiene. */
  name: string;
  onName: (name: string) => void;
  /** Si puede no ser una parte, qué hacer entonces. */
  onNone?: () => void;
  onClose: () => void;
}

/** Cómo se llama una parte. Con los nombres de siempre es un solo toque, y ya toma su color. */
export function PartName({ name, onName, onNone, onClose }: PartNameProps) {
  const [other, setOther] = useState(name);
  return (
    <Sheet
      title="Nombre de la parte"
      {...(name && { detail: `Ahora se llama ${name}.` })}
      onClose={onClose}
    >
      {(close) => {
        const choose = (chosen: string) => {
          onName(chosen);
          close();
        };
        return (
          <>
            <fieldset aria-label="Nombres de siempre" className="grid grid-cols-3 gap-2">
              {USUAL.map((usual) => (
                <button
                  key={usual}
                  type="button"
                  data-tone={kindOf(usual)}
                  aria-current={usual === name || undefined}
                  onClick={() => choose(usual)}
                  className="clip min-h-13 rounded-xl px-1.5 leading-tight font-semibold tracking-tight max-[380px]:text-sm"
                >
                  {usual}
                </button>
              ))}
            </fieldset>
            <form
              onSubmit={(event) => {
                event.preventDefault();
                choose(other);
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
              <Button type="submit" main disabled={!other.trim()} className="mt-3 w-full">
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
