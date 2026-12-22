import type { LucideIcon } from "lucide-react";
import type { ButtonHTMLAttributes } from "react";

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  icon?: LucideIcon;
  /** El que conviene tocar ahora. */
  main?: boolean;
}

export function Button({ icon: Icon, main, className = "", children, ...rest }: ButtonProps) {
  const colors = main ? "bg-bright text-ground" : "bg-raised text-ink";
  return (
    <button
      type="button"
      className={`inline-flex min-h-14 items-center justify-center gap-3 rounded-2xl px-6 py-3 text-lg font-semibold transition active:scale-[0.98] disabled:opacity-60 ${colors} ${className}`}
      {...rest}
    >
      {Icon && <Icon aria-hidden className="size-6 shrink-0" />}
      {children}
    </button>
  );
}
