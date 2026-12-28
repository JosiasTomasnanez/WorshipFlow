import type { ReactNode } from "react";
import { BackLink } from "./back-link";
import { useSamePlace } from "./use-same-place";

interface PageProps {
  tone?: string;
  /** Con lugar, en dos columnas. */
  wide?: boolean;
  /** Para volver a otro lado que no sea el inicio. Con `null` no hay adónde. */
  back?: ReactNode;
  /** Si en la misma dirección hay otra pantalla, su nombre: cada una recuerda por dónde iba. */
  place?: string;
  /** Lo principal que se puede hacer: queda siempre a la vista. */
  action?: ReactNode;
  children: ReactNode;
}

/** Una pantalla que no es para tocar: se lee de arriba abajo y se desliza. */
export function Page(props: PageProps) {
  const { tone, wide = false, place, back = <BackLink />, action, children } = props;
  useSamePlace(place);
  return (
    <main data-tone={tone} className="min-h-dvh bg-ground text-ink">
      <div
        className={`screen-pad mx-auto flex min-h-dvh flex-col gap-6 flat:gap-3 ${wide ? "max-w-6xl" : "max-w-3xl"}`}
      >
        {action ? (
          <header className="-order-3 sticky top-0 z-10 -my-2 flex items-center justify-between gap-4 bg-ground py-2">
            {back}
            {action}
          </header>
        ) : (
          back && <div className="-order-3">{back}</div>
        )}
        {children}
      </div>
    </main>
  );
}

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
