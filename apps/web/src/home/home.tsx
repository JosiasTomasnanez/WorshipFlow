import { useEffect } from "react";
import { tidy } from "../song/library";
import { useSetlists, useSongs } from "../song/use-saved";
import { Library } from "./library";
import { Welcome } from "./welcome";

/** Lo primero que se ve: lo que hay en este equipo, o cómo empezar si todavía no hay nada. */
export function Home() {
  const songs = useSongs();
  const setlists = useSetlists();
  useEffect(() => {
    tidy().catch(() => {
      // Es para liberar lugar. Si no se puede ahora, será la próxima vez.
    });
  }, []);
  // Es un instante. Mostrar una cosa y cambiarla por la otra se vería peor.
  if (!songs || !setlists) return null;
  const some = songs.length > 0 || setlists.length > 0;
  return some ? <Library songs={songs} setlists={setlists} /> : <Welcome />;
}
