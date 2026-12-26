import { useEffect, useState } from "react";
import type { Player } from "../audio/player";
import { playChorus } from "./use-check";

/** Menos que esto no alcanza para que el sistema llegue a dormir la app. */
const SHORTEST = 6;

/** Deja sonando la canción y mide qué pasó mientras la pantalla estuvo bloqueada. */
export function LockTest({ player, onDone }: { player: Player; onDone: (heard: number) => void }) {
  const [tooShort, setTooShort] = useState(false);

  useEffect(() => {
    playChorus(player);
    let left: { wall: number; audio: number; dropouts: number } | null = null;
    const look = async () => {
      const now = {
        wall: performance.now() / 1000,
        audio: player.context.currentTime,
        dropouts: player.status().dropouts,
      };
      if (document.visibilityState === "hidden") {
        left = now;
      } else if (left) {
        const away = now.wall - left.wall;
        const heard = Math.min(1, (now.audio - left.audio) / away);
        const cut = now.dropouts > left.dropouts;
        left = null;
        setTooShort(away < SHORTEST);
        if (player.context.state !== "running") void player.context.resume();
        if (away >= SHORTEST) onDone(cut ? Math.min(heard, 0.5) : heard);
      }
    };
    document.addEventListener("visibilitychange", look);
    return () => {
      document.removeEventListener("visibilitychange", look);
      player.stop(0.3, true);
    };
  }, [player, onDone]);

  return (
    <section aria-live="polite">
      <h2 className="text-2xl font-bold">Ahora bloqueá la pantalla</h2>
      <p className="mt-2 max-w-prose text-soft">
        {tooShort
          ? "Fue muy corto. Bloqueala de nuevo y contá hasta diez antes de volver."
          : "Usá el botón del costado, contá hasta diez y desbloqueala. Fijate si la música sigue."}
      </p>
    </section>
  );
}
