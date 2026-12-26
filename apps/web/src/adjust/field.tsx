import { PencilLine } from "lucide-react";
import { type ChangeEvent, type KeyboardEvent, useEffect, useRef, useState } from "react";

interface FieldProps {
  label: string;
  value: string;
  placeholder?: string;
  longest?: number;
  /** Es un título: lo largo sigue en otro renglón, y un lápiz avisa que se puede cambiar. */
  grows?: boolean;
  /** Lo que quedó escrito, cuando se deja de escribir. */
  onDone: (text: string) => void;
  className?: string;
}

/** Milisegundos sin escribir para darlo por terminado. */
const PAUSE = 600;

/** Un renglón para escribir. Se guarda solo: al salir de la pantalla no se pierde lo último. */
export function Field(props: FieldProps) {
  const { label, value, placeholder, longest, grows, onDone, className } = props;
  const [text, setText] = useState(value);
  const latest = useRef({ text, value, onDone });
  latest.current = { text, value, onDone };
  const finish = useRef(() => {
    const { text, value, onDone } = latest.current;
    if (text.trim() !== value) onDone(text.trim());
  });
  // biome-ignore lint/correctness/useExhaustiveDependencies: se cuenta desde la última letra.
  useEffect(() => {
    const pause = setTimeout(finish.current, PAUSE);
    return () => clearTimeout(pause);
  }, [text]);
  useEffect(() => {
    // En un celu, cerrar la app o pasar a otra solo avisa así.
    const leave = () => document.visibilityState === "hidden" && finish.current();
    document.addEventListener("visibilitychange", leave);
    return () => {
      document.removeEventListener("visibilitychange", leave);
      finish.current();
    };
  }, []);
  const shared = {
    "aria-label": label,
    value: text,
    placeholder,
    maxLength: longest,
    enterKeyHint: "done",
    autoCapitalize: "sentences",
    autoComplete: "off",
    onChange: (event: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
      setText(event.target.value.replace(/\n/g, " ")),
    onBlur: () => finish.current(),
    onKeyDown: (event: KeyboardEvent<HTMLElement>) =>
      event.key === "Enter" && event.currentTarget.blur(),
  } as const;
  const look = `min-w-0 bg-transparent select-text placeholder:text-soft/70 ${className}`;
  if (!grows) return <input type="text" {...shared} className={look} />;
  // El texto escrito también abajo le da el alto: el recuadro solo no crece en un navegador viejo.
  return (
    <label className="flex items-start gap-3">
      <span className="grid min-w-0 flex-1">
        <span aria-hidden className={`invisible col-start-1 row-start-1 break-words ${look}`}>
          {`${text || placeholder} `}
        </span>
        <textarea
          rows={1}
          {...shared}
          className={`col-start-1 row-start-1 resize-none overflow-hidden ${look}`}
        />
      </span>
      <PencilLine aria-hidden className="mt-2 size-5 shrink-0 text-soft" />
    </label>
  );
}
