import { Minus, Plus } from "lucide-react";
import { useEffect, useState } from "react";
import { TouchButton } from "../ui/touch-button";
import { type Channel, type Mix, nudgeClick } from "./mix";

interface ClickLevelProps {
  mix: Mix;
  onMix: (mix: Mix) => void;
  /** Se tocó algo de acá. */
  onUse?: () => void;
  className?: string;
}

/** El click más fuerte o más bajo, sin salir de la letra. */
export function ClickLevel({ mix, onMix, onUse, className = "" }: ClickLevelProps) {
  const { level, muted } = mix.groups.find(({ id }) => id === "click") as Channel;
  const step = (by: 1 | -1) => {
    onMix(nudgeClick(mix, by));
    onUse?.();
  };
  const button =
    "key grid h-full max-h-12 min-w-11 flex-1 place-items-center rounded-xl transition-[filter,scale] active:scale-[0.95] active:brightness-125 disabled:opacity-40";
  return (
    <fieldset
      aria-label="Volumen del click"
      className={`flex items-center gap-1 tracking-normal ${className}`}
    >
      <TouchButton
        means="menos"
        aria-label="Click más bajo"
        disabled={muted || level === 0}
        onPress={() => step(-1)}
        className={button}
      >
        <Minus aria-hidden className="size-5" />
      </TouchButton>
      <p className="w-14 text-center leading-none">
        <span className="block text-[0.6875rem] font-medium text-soft">Click</span>
        <span className="mt-1 block font-mono text-base leading-none font-semibold tabular-nums">
          {muted ? "callado" : Math.round(level * 100)}
        </span>
      </p>
      <TouchButton
        means="más"
        aria-label="Click más fuerte"
        onPress={() => step(1)}
        className={button}
      >
        <Plus aria-hidden className="size-5" />
      </TouchButton>
    </fieldset>
  );
}

/** Cuánto queda abierto después del último toque. */
const OPEN = 4000;

/** Se abre con un toque y se cierra solo: nadie que está tocando tiene que acordarse de cerrarlo. */
export function useBriefly(): [open: boolean, keep: () => void] {
  const [touched, setTouched] = useState<number | null>(null);
  useEffect(() => {
    if (touched === null) return;
    const timer = setTimeout(() => setTouched(null), OPEN);
    return () => clearTimeout(timer);
  }, [touched]);
  return [touched !== null, () => setTouched(performance.now())];
}
