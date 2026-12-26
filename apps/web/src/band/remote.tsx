import { Actions } from "../live/controls";
import type { Around } from "../live/lineup";
import type { View } from "../live/look";
import type { Song } from "../song/demo";
import type { Follower } from "./follower";
import type { Turn } from "./wire";

interface RemoteProps {
  follower: Follower;
  song: Song;
  view: View;
  turn: Turn;
  around: Around | null;
}

/** Los mismos botones que en el equipo que dirige. Si no van a hacer nada, dice por qué. */
export function Remote({ follower, song, view, turn, around }: RemoteProps) {
  const why = reason(follower, view, turn);
  if (!why) return <Actions song={song} view={view} stage={follower.hands} around={around} />;
  return (
    <p
      role="status"
      className="grid place-items-center overflow-hidden rounded-2xl bg-raised px-6 text-center text-lg leading-snug text-balance text-soft [grid-area:controls]"
    >
      {why}
    </p>
  );
}

function reason({ link }: Follower, { asleep }: View, { ready, running }: Turn): string | null {
  if (link !== "in") return "Sin conexión con el equipo que dirige. Vuelve a probar solo.";
  if (!ready) {
    return running
      ? "Preparando la canción…"
      : "Falta cargar la canción en el equipo que dirige. Desde ahí se prende el sonido.";
  }
  return asleep ? "El equipo que dirige frenó el sonido. Hay que volver a prenderlo ahí." : null;
}
