interface SwitchProps {
  label: string;
  on: boolean;
  disabled?: boolean;
  onChange: (on: boolean) => void;
}

/** Algo que se prende o se apaga. */
export const Switch = ({ label, on, disabled, onChange }: SwitchProps) => (
  <button
    type="button"
    role="switch"
    aria-checked={on}
    disabled={disabled}
    onClick={() => onChange(!on)}
    className="flex min-h-12 w-full items-center justify-between gap-4 text-left font-semibold disabled:opacity-55"
  >
    {label}
    <span
      aria-hidden
      className={`relative h-8 w-14 shrink-0 rounded-full inset-ring inset-ring-line transition-colors ${on ? "bg-bright" : "bg-deep"}`}
    >
      <span
        className={`absolute top-1 left-1 size-6 rounded-full transition-transform ${on ? "translate-x-6 bg-dark" : "bg-soft"}`}
      />
    </span>
  </button>
);
