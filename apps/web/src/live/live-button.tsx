import { type LucideIcon, Pause, Play, SkipBack, SkipForward, Square } from "lucide-react";
import type { ButtonHTMLAttributes } from "react";

/** Los de cualquier reproductor se reconocen por la figura llena. */
const SOLID = new Set<LucideIcon>([Pause, Play, SkipBack, SkipForward, Square]);

interface LiveButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  icon: LucideIcon;
  name: string;
  /** Segundo renglón, en el color de la parte. */
  detail?: string | undefined;
  /** De qué color se enciende. Sin él, el de la parte que suena. */
  tone?: string | undefined;
  lit?: boolean | undefined;
  /** Con el ícono al costado, para los que ocupan dos lugares. */
  wide?: boolean;
}

/** Un botón que se acierta sin mirar. */
export function LiveButton(props: LiveButtonProps) {
  const { icon: Icon, name, detail, tone, lit, wide, className = "", ...rest } = props;
  const shape = wide
    ? "flex-row gap-3 px-4 text-left text-[1.0625rem] flat:gap-2.5 flat:px-3 flat:text-base tight:gap-2.5 tight:px-3 tight:text-base desk:gap-4.5 desk:px-6 desk:text-xl"
    : "flex-col gap-1.5 px-1 text-center text-[0.8125rem] flat:gap-1 tight:gap-1 tight:text-xs desk:gap-2 desk:text-base";
  return (
    <button
      type="button"
      data-tone={tone}
      className={`flex min-w-0 items-center justify-center rounded-2xl leading-[1.05] font-semibold tracking-tight transition-[filter,scale,opacity] active:scale-[0.97] active:brightness-125 disabled:opacity-40 tight:rounded-xl ${shape} ${lit ? "key-lit" : "key"} ${className}`}
      {...rest}
    >
      <Icon
        aria-hidden
        className={`shrink-0 stroke-[2.1] ${wide ? "size-7 max-[340px]:hidden flat:size-6 tight:size-6 desk:size-8" : "size-6 flat:size-5 tight:size-5 tiny:size-4.5 desk:size-7"} ${SOLID.has(Icon) ? "fill-current" : ""} ${lit ? "" : detail ? "text-bright" : "text-[#c9d0d8]"}`}
      />
      <span className="flex min-w-0 flex-col gap-1.5 tight:gap-1">
        <span className={wide ? "truncate pb-px" : "text-balance"}>{name}</span>
        {detail && (
          <span
            className={`truncate pb-px text-[0.86em] ${lit ? "opacity-80" : "text-bright"} tabular-nums`}
          >
            {detail}
          </span>
        )}
      </span>
    </button>
  );
}
