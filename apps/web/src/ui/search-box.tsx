import { Search } from "lucide-react";

interface SearchBoxProps {
  value: string;
  onChange: (text: string) => void;
  className?: string;
}

/** Donde se escribe para buscar una canción. */
export const SearchBox = ({ value, onChange, className = "" }: SearchBoxProps) => (
  <label
    className={`flex min-w-0 items-center gap-2 rounded-xl bg-deep px-3 inset-ring inset-ring-line focus-within:inset-ring-soft ${className}`}
  >
    <Search aria-hidden className="size-5 shrink-0 text-soft" />
    <input
      type="search"
      aria-label="Buscar una canción"
      placeholder="Buscar"
      value={value}
      autoComplete="off"
      autoCorrect="off"
      spellCheck={false}
      enterKeyHint="search"
      onChange={(event) => onChange(event.target.value)}
      className="h-11 min-w-0 flex-1 bg-transparent text-base outline-none placeholder:text-soft"
    />
  </label>
);
