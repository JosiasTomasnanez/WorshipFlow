import { Minus, Plus } from "lucide-react";
import { useEffect, useState } from "react";
import { HIGHEST } from "./signals";

interface NoteRowProps {
  name: string;
  detail: string;
  note: number;
  /** La más alta que se puede elegir. */
  most?: number;
  onChange: (note: number) => void;
  /** La manda, para ver qué hace el otro programa. Con `null` no se ofrece, y sin nada no hay a quién. */
  onTry: (() => void) | null | undefined;
}

const STEP =
  "key grid size-12 shrink-0 place-items-center rounded-xl disabled:opacity-40 touch-manipulation";

/** Qué nota se manda, con el número como lo muestra el otro programa. */
export function NoteRow({ name, detail, note, most = HIGHEST, onChange, onTry }: NoteRowProps) {
  const [text, setText] = useState(`${note}`);
  useEffect(() => setText(`${note}`), [note]);
  const write = (value: string) => {
    const digits = value.replace(/\D/g, "");
    setText(digits);
    if (digits && Number(digits) <= most) onChange(Number(digits));
  };
  return (
    <li className="flex flex-col gap-3 sm:flex-row sm:items-center">
      <div className="min-w-0 flex-1">
        <p className="leading-tight font-semibold tracking-tight">{name}</p>
        <p className="mt-1 text-[0.875rem] leading-snug text-soft text-pretty">{detail}</p>
      </div>
      <div className="flex shrink-0 gap-2">
        <button
          type="button"
          aria-label={`Una nota menos: ${name}`}
          disabled={note <= 0}
          onClick={() => onChange(note - 1)}
          className={STEP}
        >
          <Minus aria-hidden className="size-5" />
        </button>
        <input
          inputMode="numeric"
          aria-label={`Nota: ${name}`}
          value={text}
          maxLength={3}
          autoComplete="off"
          enterKeyHint="done"
          onChange={(event) => write(event.target.value)}
          onFocus={(event) => event.target.select()}
          onBlur={() => setText(`${note}`)}
          className="h-12 w-16 min-w-0 flex-1 rounded-xl bg-ground text-center font-mono text-xl font-semibold tracking-tighter inset-ring inset-ring-line select-text sm:flex-none"
        />
        <button
          type="button"
          aria-label={`Una nota más: ${name}`}
          disabled={note >= most}
          onClick={() => onChange(note + 1)}
          className={STEP}
        >
          <Plus aria-hidden className="size-5" />
        </button>
        {onTry !== null && <Try name={name} onTry={onTry} />}
      </div>
    </li>
  );
}

/** Manda la nota ahora, para ver qué hace el otro programa. */
export const Try = ({ name, onTry }: { name: string; onTry: (() => void) | undefined }) => (
  <button
    type="button"
    aria-label={`Probar: ${name}`}
    disabled={!onTry}
    onClick={onTry}
    className="key h-12 shrink-0 rounded-xl px-4 font-semibold tracking-tight disabled:opacity-40"
  >
    Probar
  </button>
);
