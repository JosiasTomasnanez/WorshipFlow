import { Minus, Plus } from "lucide-react";
import type { ReactNode } from "react";

interface NudgeProps {
  /** Qué se cambia. */
  children: ReactNode;
  /** En cuánto está. */
  value: string;
  /** Qué hace cada botón. Sin poder más para un lado, ese está apagado. */
  less: Way;
  more: Way;
}

interface Way {
  name: string;
  onClick?: (() => void) | undefined;
}

/** Un número que se corre de a uno. Se puede tocar muchas veces seguidas. */
export const Nudge = ({ children, value, less, more }: NudgeProps) => (
  <div className="flex min-w-0 items-center gap-2.5">
    <div className="min-w-0 flex-1 text-sm leading-tight font-semibold desk:text-base">
      {children}
    </div>
    <div className="flex w-60 shrink-0 items-center rounded-xl bg-deep p-1 inset-ring inset-ring-line min-[400px]:w-64 desk:w-96">
      <Side {...less} icon={Minus} />
      <output className="min-w-0 flex-1 px-2 text-center text-sm leading-tight font-semibold text-balance desk:text-base">
        {value}
      </output>
      <Side {...more} icon={Plus} />
    </div>
  </div>
);

const Side = ({ name, onClick, icon: Icon }: Way & { icon: typeof Minus }) => (
  <button
    type="button"
    aria-label={name}
    disabled={!onClick}
    onClick={onClick}
    className="key grid min-h-9 w-12 shrink-0 place-items-center rounded-lg disabled:opacity-40 desk:w-16"
  >
    <Icon aria-hidden className="size-4.5" />
  </button>
);
