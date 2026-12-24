interface SwitchProps {
  label: string;
  /** Algo más que haga falta saber, abajo y más chico. */
  detail?: string | false;
  on: boolean;
  disabled?: boolean;
  onChange: (on: boolean) => void;
}

/** Algo que se prende o se apaga. */
export const Switch = ({ label, detail, on, disabled, onChange }: SwitchProps) => (
  <button
    type="button"
    role="switch"
    aria-checked={on}
    disabled={disabled}
    onClick={() => onChange(!on)}
    className="flex min-h-12 w-full items-center justify-between gap-4 text-left font-semibold disabled:opacity-55"
  >
    {detail ? (
      <span className="min-w-0 py-1.5 leading-tight">
        <span className="block wrap-anywhere">{label}</span>
        <span className="mt-1 block text-sm font-medium text-soft">{detail}</span>
      </span>
    ) : (
      label
    )}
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
