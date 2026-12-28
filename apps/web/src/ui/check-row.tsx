import { Check } from "lucide-react";

interface CheckRowProps {
  title: string;
  detail: string;
  on: boolean;
  onToggle: () => void;
}

/** Algo de una lista que se puede dejar afuera. */
export const CheckRow = ({ title, detail, on, onToggle }: CheckRowProps) => (
  <li>
    <label className="flex min-h-16 cursor-pointer items-center gap-3.5 rounded-2xl bg-deep p-3.5 inset-ring inset-ring-line has-focus-visible:outline-2 has-focus-visible:outline-offset-2">
      <input type="checkbox" checked={on} onChange={onToggle} className="sr-only" />
      <span
        aria-hidden
        className={`grid size-7 shrink-0 place-items-center rounded-lg inset-ring inset-ring-line ${on ? "bg-bright text-dark" : "bg-ground"}`}
      >
        {on && <Check className="size-5" strokeWidth={3} />}
      </span>
      <span className="min-w-0">
        <span className="line-clamp-2 leading-tight font-semibold tracking-tight wrap-anywhere">
          {title}
        </span>
        <span className="mt-1 block truncate text-[0.875rem] text-soft">{detail}</span>
      </span>
    </label>
  </li>
);
