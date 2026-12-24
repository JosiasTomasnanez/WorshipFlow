import { useState } from "react";
import type { Manner } from "../song/manner";
import { LiveSong } from "./live-song";
import type { Playable } from "./playable";
import { Program } from "./program";
import { useDesk } from "./use-desk";

interface LiveScreenProps extends Playable {
  note?: string;
  /** Es una pantalla más de la app, y se puede volver al inicio. */
  home?: boolean;
  /** Se entró solo para armar las partes y el orden: al terminar, se vuelve a la pantalla de antes. */
  arrangeOnly?: boolean;
  /** Eligieron otro tono o tempo. */
  onManner?: (manner: Manner) => void;
}

/** El modo pianista con una canción suelta. */
export function LiveScreen({ home = false, ...song }: LiveScreenProps) {
  const [program] = useState(() => new Program());
  const desk = useDesk(program, home);
  return <LiveSong {...song} program={program} desk={desk} home={home} />;
}
