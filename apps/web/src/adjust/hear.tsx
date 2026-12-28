import { Pause, Play } from "lucide-react";
import type { Listen } from "./use-listen";

interface HearProps {
  /** Cómo se llama lo que suena con este botón. */
  name: string;
  label: string;
  listen: Listen;
  onPlay: () => void;
}

/** Escuchar un pedacito, al lado de lo que se está corrigiendo. */
export function Hear({ name, label, listen, onPlay }: HearProps) {
  const on = listen.playing === name;
  const Icon = on ? Pause : Play;
  return (
    <button
      type="button"
      aria-label={on ? "Parar" : label}
      onClick={() => (on ? listen.stop() : onPlay())}
      className={`grid size-11 shrink-0 place-items-center rounded-xl transition active:scale-[0.97] ${on ? "key-lit" : "key"}`}
    >
      <Icon
        aria-hidden
        className={`size-4.5 fill-current ${on && listen.loading ? "animate-pulse" : ""}`}
      />
    </button>
  );
}
