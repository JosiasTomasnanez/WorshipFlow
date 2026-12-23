import type { ReactNode } from "react";
import { BackLink } from "./back-link";

interface PageProps {
  tone?: string;
  /** Con lugar, en dos columnas. */
  wide?: boolean;
  /** Lo principal que se puede hacer: queda siempre a la vista. */
  action?: ReactNode;
  children: ReactNode;
}

/** Una pantalla que no es para tocar: se lee de arriba abajo y se desliza. */
export const Page = ({ tone, wide = false, action, children }: PageProps) => (
  <main data-tone={tone} className="min-h-dvh bg-ground text-ink">
    <div
      className={`screen-pad mx-auto flex min-h-dvh flex-col gap-6 flat:gap-3 ${wide ? "max-w-6xl" : "max-w-3xl"}`}
    >
      {action ? (
        <header className="sticky top-0 z-10 -my-2 flex items-center justify-between gap-4 bg-ground py-2">
          <BackLink />
          {action}
        </header>
      ) : (
        <BackLink />
      )}
      {children}
    </div>
  </main>
);

/** Con `arrived`, quien la usa con la voz del celu se entera de que cambió la pantalla. */
export const Title = ({ children, arrived }: { children: ReactNode; arrived?: boolean }) => (
  <h1
    ref={(title) => {
      if (arrived) title?.focus();
    }}
    tabIndex={-1}
    className="text-4xl leading-[1.05] font-bold tracking-[-0.035em] text-balance outline-none sm:text-5xl flat:text-3xl"
  >
    {children}
  </h1>
);

/** Un recuadro donde se lee algo. */
export const PANEL = "rounded-[1.125rem] bg-deep p-4 inset-ring inset-ring-line sm:p-6";
