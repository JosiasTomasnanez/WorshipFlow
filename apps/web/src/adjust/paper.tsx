interface PaperProps {
  label: string;
  value: string;
  rows: number;
  placeholder?: string;
  onChange: (text: string) => void;
}

/**
 * Una hoja para escribir la letra con sus acordes. Con letra de ancho fijo y sin cortar los renglones: si no,
 * los acordes se corren de su sílaba.
 */
export const Paper = ({ label, onChange, ...rest }: PaperProps) => (
  <textarea
    aria-label={label}
    autoCapitalize="sentences"
    autoComplete="off"
    autoCorrect="off"
    spellCheck={false}
    wrap="off"
    onChange={(event) => onChange(event.target.value)}
    className="block w-full resize-none overflow-auto whitespace-pre rounded-xl bg-deep p-4 font-mono text-base leading-snug inset-ring inset-ring-line select-text placeholder:text-soft/70"
    {...rest}
  />
);

export const SHEET_EXAMPLE = `Verso 1
D            G
Primer renglón
A            D
Segundo renglón

Coro
…`;
