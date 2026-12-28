import { type LucideIcon, Pause, Play, SkipBack, SkipForward, Square } from "lucide-react";
import type { ReactNode } from "react";
import { TouchButton, type TouchButtonProps } from "../ui/touch-button";

/** Los de cualquier reproductor se reconocen por la figura llena. */
const SOLID = new Set<LucideIcon>([Pause, Play, SkipBack, SkipForward, Square]);

const LONG =
  "line-clamp-2 leading-[1.2] font-medium whitespace-normal wrap-anywhere tight:line-clamp-1";

interface LiveButtonProps extends Omit<TouchButtonProps, "means"> {
  icon: LucideIcon;
  name: string;
  /** Qué hace, si el nombre no alcanza para saber que cambió. */
  means?: string;
  /** Segundo renglón, en el color de la parte. */
  detail?: string | undefined;
  /** Lo que sigue en ese renglón, y se lee siempre entero aunque lo de antes no entre. */
  tail?: ReactNode;
  /** Lo que dice el segundo renglón puede ser largo: ocupa dos donde haya alto. */
  long?: boolean | undefined;
  /** De qué color se enciende. Sin él, el de la parte que suena. */
  tone?: string | undefined;
  lit?: boolean | undefined;
  /** Con el ícono al costado, para los que ocupan dos lugares. */
  wide?: boolean;
}

/** Un botón que se acierta sin mirar. */
export function LiveButton(props: LiveButtonProps) {
  const {
    icon: Icon,
    name,
    detail,
    tail,
    long,
    tone,
    lit,
    wide,
    means,
    className = "",
    ...rest
  } = props;
  const shape = wide
    ? "flex-row gap-3 px-4 text-left text-[1.0625rem] max-[400px]:gap-2 max-[400px]:px-3 max-[400px]:text-base flat:gap-2.5 flat:px-3 flat:text-base tight:gap-2.5 tight:px-3 tight:text-base desk:gap-2.5 desk:px-3.5 desk:text-lg desk:roomy:gap-4.5 desk:roomy:px-6 desk:roomy:text-xl"
    : "flex-col gap-1.5 px-1 text-center text-[0.8125rem] flat:gap-1 tight:gap-1 tight:text-xs desk:gap-2 desk:text-base";
  return (
    <TouchButton
      means={means ?? `${name} ${rest["aria-pressed"] ?? ""}`}
      data-tone={tone}
      className={`flex min-w-0 items-center justify-center rounded-2xl leading-[1.05] font-semibold tracking-tight transition-[filter,scale,opacity] active:scale-[0.97] active:brightness-125 disabled:opacity-40 tight:rounded-xl ${shape} ${lit ? "key-lit" : "key"} ${className}`}
      {...rest}
    >
      <Icon
        aria-hidden
        className={`shrink-0 stroke-[2.1] ${wide ? "size-7 max-[400px]:size-6 max-[350px]:hidden flat:size-6 tight:size-6 desk:size-8" : "size-6 flat:size-5 tight:size-5 tiny:size-4.5 desk:size-7"} ${SOLID.has(Icon) ? "fill-current" : ""} ${lit ? "" : detail ? "text-bright" : "text-[#c9d0d8]"}`}
      />
      <span className="flex min-w-0 flex-col gap-1.5 tight:gap-1">
        <span data-name className={wide ? "truncate pb-px" : "text-balance"}>
          {name}
        </span>
        {detail && (
          <span
            className={`flex pb-px text-[0.86em] whitespace-pre ${lit ? "opacity-80" : "text-bright"} tabular-nums`}
          >
            <span className={long ? LONG : "truncate"}>{detail}</span>
            {tail && <span className="shrink-0">{tail}</span>}
          </span>
        )}
      </span>
    </TouchButton>
  );
}
