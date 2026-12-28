import type { ReactNode } from "react";

interface CardProps {
  title: string;
  /** Lo que conviene mirar, en amarillo. */
  alert?: string | undefined;
  /** A la derecha del título. */
  aside?: ReactNode;
  children: ReactNode;
}

/** Una cosa para revisar de la canción. */
export const Card = ({ title, alert, aside, children }: CardProps) => (
  <section className="min-w-0 space-y-4 rounded-[1.125rem] bg-deep p-4 inset-ring inset-ring-line sm:p-5">
    <header className="flex min-h-7 items-center justify-between gap-4">
      <h2 className="text-xl leading-tight font-semibold tracking-tight">{title}</h2>
      {aside}
    </header>
    {alert && (
      <p data-tone="careful" className="text-[0.9375rem] leading-snug text-bright">
        {alert}
      </p>
    )}
    {children}
  </section>
);

export const Hint = ({ children }: { children: ReactNode }) => (
  <p className="text-[0.9375rem] leading-snug text-soft">{children}</p>
);

/** Los botones de una tarjeta: más chicos que los que se usan tocando. */
export const SMALL = "min-h-11! rounded-xl! px-4! py-2! text-base!";
