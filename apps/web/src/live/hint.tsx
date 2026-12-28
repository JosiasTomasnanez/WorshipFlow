import { Megaphone, Mic, PencilLine } from "lucide-react";
import { useState } from "react";
import type { Section } from "../song/demo";
import { HINTS, hintAs } from "../song/hints";
import { LONGEST_HINT } from "../song/scene";
import { Button } from "../ui/button";
import { Name } from "../ui/name";
import { Sheet } from "../ui/sheet";

/**
 * Lo que hay que tener en cuenta en esta parte, arriba de la letra: lo que les indicaron a todos, y lo que se anotó
 * quien mira. Van en el mismo renglón, para no sacarle lugar a la letra.
 */
export const HintStrip = ({ hint, note }: Pick<Section, "hint" | "note">) =>
  (hint || note) && (
    <div className="flex h-10 shrink-0 items-center gap-4 bg-bright/14 px-4 text-lg leading-none font-semibold text-bright tight:h-8 tight:text-base low:h-8 low:text-base desk:h-13 desk:gap-6 desk:px-6.5 desk:text-2xl">
      {hint && (
        <p className="flex h-full min-w-0 flex-1 items-center gap-2 desk:gap-3">
          <Megaphone aria-hidden className="size-[1.1em] shrink-0" />
          <span className="sr-only">Indicación:</span>
          <Name>{hint}</Name>
        </p>
      )}
      {note && (
        <p className="flex h-full min-w-0 flex-1 items-center gap-2 text-ink desk:gap-3">
          <PencilLine aria-hidden className="size-[1em] shrink-0 text-soft" />
          <span className="sr-only">Tu nota:</span>
          <Name>{note}</Name>
        </p>
      )}
    </div>
  );

interface HintSheetProps {
  /** La parte. */
  name: string;
  hint: string;
  onHint: (hint: string) => void;
  onClose: () => void;
}

/** Elegir la indicación de una parte. Con las de siempre es un solo toque. */
export function HintSheet({ name, hint, onHint, onClose }: HintSheetProps) {
  const [own, setOwn] = useState(hintAs(hint, () => true) ? "" : hint);
  return (
    <Sheet
      title="Indicación"
      detail={`Para los que tocan, al llegar a ${name}. No cambia cómo suenan las pistas.`}
      onClose={onClose}
    >
      {(close) => {
        const choose = (chosen: string) => {
          onHint(chosen);
          close();
        };
        return (
          <>
            <fieldset aria-label="Indicaciones de siempre" className="grid grid-cols-3 gap-2">
              {HINTS.map((one) => (
                <button
                  key={one}
                  type="button"
                  aria-pressed={one === hint}
                  onClick={() => choose(one)}
                  className="key min-h-13 rounded-xl px-1.5 leading-tight font-semibold tracking-tight text-balance aria-pressed:bg-bright aria-pressed:text-dark max-[380px]:text-sm"
                >
                  {one}
                </button>
              ))}
            </fieldset>
            <p className="flex items-center gap-2 text-sm text-soft">
              <Mic aria-hidden className="size-4 shrink-0" />
              Estas también las dice la voz guía de la app, un compás antes que el nombre.
            </p>
            <form
              onSubmit={(event) => {
                event.preventDefault();
                choose(own);
              }}
            >
              <label className="block font-semibold">
                Otra
                <input
                  value={own}
                  maxLength={LONGEST_HINT}
                  autoComplete="off"
                  enterKeyHint="done"
                  placeholder="Por ejemplo: segunda voz"
                  onChange={(event) => setOwn(event.target.value)}
                  className="mt-2 block h-13 w-full rounded-xl bg-deep px-4 text-lg font-medium inset-ring inset-ring-line select-text"
                />
              </label>
              <Button type="submit" main disabled={!own.trim()} className="mt-4 w-full">
                Listo
              </Button>
            </form>
            {hint && (
              <Button onClick={() => choose("")} className="w-full">
                Sin indicación
              </Button>
            )}
          </>
        );
      }}
    </Sheet>
  );
}
