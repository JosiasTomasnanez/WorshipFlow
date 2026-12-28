import type { ReactNode } from "react";
import { AlertDot } from "./alert-dot";

interface SegmentsProps<T extends string> {
  label: string;
  /** Con un dibujo, el nombre lo oye quien usa un lector de pantalla. */
  options: readonly {
    value: T;
    name: string;
    /** Lo que oye quien usa un lector de pantalla, si el nombre solo no alcanza. */
    said?: string;
    picture?: ReactNode;
    /** Hay algo ahí que conviene saber sin entrar: se marca con un punto. */
    alert?: string | false;
  }[];
  value: T;
  onChange: (value: T) => void;
  disabled?: boolean;
  className?: string;
}

/** Unas pocas opciones a la vista, una sola elegida. */
export function Segments<T extends string>(props: SegmentsProps<T>) {
  const { label, options, value, onChange, disabled, className = "" } = props;
  return (
    <fieldset
      aria-label={label}
      disabled={disabled}
      className={`flex rounded-xl bg-deep p-1 inset-ring inset-ring-line disabled:opacity-45 ${className}`}
    >
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          aria-pressed={option.value === value}
          aria-label={option.said ?? (option.picture ? option.name : undefined)}
          onClick={() => onChange(option.value)}
          className="relative min-h-9 flex-1 rounded-lg px-3 text-sm font-semibold text-soft transition-colors aria-pressed:bg-white/14 aria-pressed:text-ink"
        >
          {option.picture ?? option.name}
          {option.alert && (
            <AlertDot className="absolute top-1.5 right-1.5">{option.alert}</AlertDot>
          )}
        </button>
      ))}
    </fieldset>
  );
}
