import type { ReactNode } from "react";

interface ChipProps {
  on: boolean;
  onClick: () => void;
  children: ReactNode;
}

/** Una palabra que se prende y se apaga, al lado de otras. */
export const Chip = ({ on, onClick, children }: ChipProps) => (
  <button
    type="button"
    aria-pressed={on}
    onClick={onClick}
    className="min-h-10 shrink-0 rounded-full px-4 text-[0.9375rem] font-semibold whitespace-nowrap text-soft inset-ring inset-ring-line transition-colors aria-pressed:bg-white/14 aria-pressed:text-ink aria-pressed:inset-ring-soft"
  >
    {children}
  </button>
);
