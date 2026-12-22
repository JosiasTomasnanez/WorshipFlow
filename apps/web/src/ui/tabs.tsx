import type { LucideIcon } from "lucide-react";

interface TabsProps<T extends string> {
  label: string;
  tabs: readonly {
    id: T;
    name: string;
    icon: LucideIcon;
    /** Hay algo ahí que conviene saber sin entrar: se marca con un punto. */
    alert?: string | false;
  }[];
  value: T;
  onChange: (id: T) => void;
}

/** Las vistas de una pantalla, arriba a la derecha. */
export function Tabs<T extends string>({ label, tabs, value, onChange }: TabsProps<T>) {
  return (
    <nav
      aria-label={label}
      className="flex shrink-0 rounded-[0.875rem] bg-deep p-0.75 inset-ring inset-ring-line flat:w-full"
    >
      {tabs.map(({ id, name, icon: Icon, alert }) => (
        <button
          key={id}
          type="button"
          aria-pressed={value === id}
          onClick={() => onChange(id)}
          className="relative flex h-10.5 w-12.5 flex-col items-center justify-center gap-0.75 rounded-[0.6875rem] text-[0.6875rem] leading-none font-semibold text-soft transition-colors min-[375px]:w-13.5 aria-pressed:bg-white/14 aria-pressed:text-ink flat:h-9 flat:w-auto flat:flex-1 tight:h-9.5 desk:w-auto desk:flex-row desk:gap-2 desk:px-4 desk:text-base"
        >
          <Icon aria-hidden className="size-4.5 desk:size-5" />
          {name}
          {alert && (
            <span
              data-tone="careful"
              className="absolute top-1 right-2.5 size-2 rounded-full bg-bright"
            >
              <span className="sr-only">: {alert}</span>
            </span>
          )}
        </button>
      ))}
    </nav>
  );
}
