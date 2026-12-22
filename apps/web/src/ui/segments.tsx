interface SegmentsProps<T extends string> {
  label: string;
  options: readonly { value: T; name: string }[];
  value: T;
  onChange: (value: T) => void;
  className?: string;
}

/** Unas pocas opciones a la vista, una sola elegida. */
export function Segments<T extends string>(props: SegmentsProps<T>) {
  const { label, options, value, onChange, className = "" } = props;
  return (
    <fieldset
      aria-label={label}
      className={`flex rounded-xl bg-deep p-1 inset-ring inset-ring-line ${className}`}
    >
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          aria-pressed={option.value === value}
          onClick={() => onChange(option.value)}
          className="min-h-9 flex-1 rounded-lg px-3 text-sm font-semibold text-soft transition-colors aria-pressed:bg-white/14 aria-pressed:text-ink"
        >
          {option.name}
        </button>
      ))}
    </fieldset>
  );
}
