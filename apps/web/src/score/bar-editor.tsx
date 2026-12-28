import { Plus, Repeat, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { type Notation, spell } from "../song/chords";
import { handy, mostChords, readBar, type Score, split } from "../song/score";

/** Los acordes que quedan a mano: entran en dos filas. */
const AT_HAND = 8;
/** Milisegundos sin escribir para darlo por terminado. */
const PAUSE = 600;

interface BarEditorProps {
  /** Lo que tiene ahora. Vacío es que sigue el acorde de antes. */
  value: string;
  name: string;
  score: Score;
  notation: Notation;
  onChange: (chords: string) => void;
  onClose: () => void;
}

/** Los acordes de un compás. Queda siempre abajo, en el mismo lugar, para pasar de uno a otro sin buscarlo. */
export function BarEditor({ value, name, score, notation, onChange, onClose }: BarEditorProps) {
  const said = (chords: string) =>
    split(chords)
      .map((one) => spell(one, notation))
      .join(" ");
  const [text, setText] = useState(said(value));
  const [shown, setShown] = useState(value);
  /** El próximo acorde que toquen se suma al que ya está. */
  const [adding, setAdding] = useState(false);
  const [paused, setPaused] = useState(text);
  // Los que están a mano no se corren mientras se los usa.
  const [chords] = useState(() => handy(score, AT_HAND));
  const read = readBar(text, score);
  if (shown !== value) {
    // Lo cambiaron con un botón.
    setShown(value);
    if (read !== value) setText(said(value));
  }

  const finish = useRef(() => {});
  finish.current = () => {
    if (read !== null && read !== value) onChange(read);
  };
  useEffect(() => {
    const pause = setTimeout(() => {
      setPaused(text);
      // Lo borraron para escribir otra cosa: todavía no es que siga igual.
      if (text.trim()) finish.current();
    }, PAUSE);
    return () => clearTimeout(pause);
  }, [text]);
  useEffect(() => () => finish.current(), []);

  const count = split(value).length;
  const full = count >= mostChords(score);
  const wrong = read === null && paused === text;
  const put = (chord: string) => {
    onChange(adding ? `${value} ${chord}` : chord);
    setAdding(false);
  };
  return (
    <div className="sticky -bottom-px z-10 -mx-4 space-y-2 border-t border-line bg-ground px-4 pt-2 pb-3">
      <div className="flex min-h-9 items-center justify-between gap-3">
        <p
          role={wrong ? "alert" : undefined}
          data-tone={wrong ? "no" : undefined}
          className={`text-[0.9375rem] leading-tight ${wrong ? "text-bright" : "text-soft"}`}
        >
          {wrong
            ? `No lo entiendo. Se escribe así: ${said("G")}, ${said("Em7")} o ${said("D/F#")}.`
            : name}
        </p>
        <button
          type="button"
          aria-label="Cerrar los acordes"
          onClick={onClose}
          className="-my-2 -mr-2 grid size-11 shrink-0 place-items-center rounded-lg text-soft"
        >
          <X aria-hidden className="size-5" />
        </button>
      </div>
      <div className="grid grid-cols-[1fr_auto_auto] gap-1.5">
        <input
          type="text"
          aria-label={`Acordes, ${name.toLowerCase()}`}
          value={text}
          placeholder="Sigue igual"
          autoCapitalize="characters"
          autoComplete="off"
          autoCorrect="off"
          spellCheck={false}
          enterKeyHint="done"
          onChange={(event) => setText(event.target.value)}
          onBlur={() => finish.current()}
          onKeyDown={(event) => event.key === "Enter" && event.currentTarget.blur()}
          className="h-12 w-full min-w-0 rounded-lg bg-deep px-3.5 text-lg font-semibold tracking-tight inset-ring inset-ring-line select-text placeholder:font-normal placeholder:text-soft/70"
        />
        <button
          type="button"
          aria-pressed={adding}
          disabled={full || count === 0}
          onClick={() => setAdding(!adding)}
          className="key flex h-12 items-center gap-1.5 rounded-lg px-3 text-sm font-semibold aria-pressed:key-lit disabled:opacity-40"
        >
          <Plus aria-hidden className="size-4" />
          Sumar otro
        </button>
        <button
          type="button"
          disabled={count === 0}
          onClick={() => {
            setAdding(false);
            onChange("");
          }}
          className="key flex h-12 items-center gap-1.5 rounded-lg px-3 text-sm font-semibold disabled:opacity-40"
        >
          <Repeat aria-hidden className="size-4" />
          Sigue igual
        </button>
      </div>
      <div className="grid grid-cols-4 gap-1.5 flat:grid-cols-8">
        {chords.map((chord) => (
          <button
            key={chord}
            type="button"
            aria-pressed={!adding && value === chord}
            onClick={() => put(chord)}
            className="key h-11 truncate rounded-lg px-1 font-semibold tracking-tight aria-pressed:key-lit"
          >
            {spell(chord, notation)}
          </button>
        ))}
      </div>
    </div>
  );
}
