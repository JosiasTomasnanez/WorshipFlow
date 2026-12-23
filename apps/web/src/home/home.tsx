import { useEffect } from "react";
import { tidy } from "../song/library";
import { useSongs } from "../song/use-songs";
import { Library } from "./library";
import { Welcome } from "./welcome";

/** Lo primero que se ve: las canciones de este equipo, o cómo empezar si todavía no hay ninguna. */
export function Home() {
  const songs = useSongs();
  useEffect(() => {
    tidy().catch(() => {
      // Es para liberar lugar. Si no se puede ahora, será la próxima vez.
    });
  }, []);
  // Es un instante. Mostrar una cosa y cambiarla por la otra se vería peor.
  if (!songs) return null;
  return songs.length > 0 ? <Library songs={songs} /> : <Welcome />;
}
