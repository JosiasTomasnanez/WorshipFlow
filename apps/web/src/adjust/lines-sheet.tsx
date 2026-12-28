import { RotateCcw } from "lucide-react";
import { useState } from "react";
import { plain } from "../song/chords";
import { barOf, timed, wordsOf } from "../song/lyrics";
import { type Recording, spanOf, startOf } from "../song/recording";
import { toneOf } from "../song/tone";
import { Button } from "../ui/button";
import { Sheet } from "../ui/sheet";
import { SMALL } from "./card";
import type { Listen } from "./use-listen";
import type { Edit } from "./use-recording";

/** Segundos que se oyen antes de la parte, para llegar preparado. */
export const LEAD = 3;

interface LinesSheetProps {
  recording: Recording;
  part: number;
  edit: Edit;
  listen: Listen;
  onClose: () => void;
}

/** Marcar cuándo entra cada renglón, mientras suena: al tocar se enciende justo ahí. */
export function LinesSheet({ recording, part, edit, listen, onClose }: LinesSheetProps) {
  const [marks, setMarks] = useState<readonly number[]>([]);
  const own = recording.parts[part];
  const { lines } = wordsOf(recording, part);
  const { on, loading, problem, seconds, from } = listen;
  const start = startOf(recording, spanOf(recording, part)[0]);
  const done = marks.length >= lines.length;
  const again = () => {
    setMarks([]);
    from(start - LEAD, "renglones");
  };
  const tap = () => {
    if (!on) return again();
    if (!loading && !done) setMarks([...marks, barOf(recording, part, seconds())]);
  };
  const line = (index: number) => plain(lines[index]?.text ?? "").trim();
  return (
    <Sheet
      title={own?.name ?? ""}
      detail="Tocá el recuadro justo cuando empieza a cantarse cada renglón."
      onClose={onClose}
    >
      {(close) => (
        <div className="space-y-3">
          <button
            type="button"
            // Al apoyar el dedo, y no al levantarlo: lo que se marca es el momento.
            onPointerDown={(event) => event.button === 0 && on && tap()}
            onClick={(event) => (event.detail === 0 || !on) && tap()}
            data-tone={own && toneOf(own)}
            className="key grid h-64 flat:h-40 w-full touch-none grid-rows-[1fr_auto_1fr] gap-3 rounded-3xl p-5 text-center select-none active:brightness-150"
          >
            <span className="self-start text-soft">
              {marks.length > 0 && line(marks.length - 1)}
            </span>
            <span className="text-2xl leading-tight font-semibold tracking-tight text-balance text-pale">
              {done ? "Listo" : line(marks.length)}
            </span>
            <span className="self-end text-soft">
              {!on && !done
                ? "Tocá para que suene"
                : (loading ?? `${marks.length} de ${lines.length}`)}
            </span>
          </button>
          {problem && <p className="text-soft">{problem}</p>}
          <div className="grid grid-cols-2 gap-2">
            <Button
              icon={RotateCcw}
              className={SMALL}
              disabled={marks.length === 0}
              onClick={again}
            >
              De nuevo
            </Button>
            <Button
              main
              className={SMALL}
              disabled={marks.length === 0}
              onClick={() => {
                edit((now) => timed(now, part, marks));
                close();
              }}
            >
              Usar así
            </Button>
          </div>
        </div>
      )}
    </Sheet>
  );
}
