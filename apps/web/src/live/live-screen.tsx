import { useState } from "react";
import type { Manner } from "../song/manner";
import { LiveSong, type Only } from "./live-song";
import type { Playable } from "./playable";
import { Program } from "./program";
import type { Rehearsal } from "./rehearsal-panel";
import { useDesk } from "./use-desk";
import type { Occasion } from "./use-orders";

interface LiveScreenProps extends Playable {
  /** Es una pantalla más de la app, y se puede volver al inicio. */
  home?: boolean;
  /** Se entró solo para armar las partes y el orden. */
  only?: Only;
  /** Si es para un repertorio, cuál. */
  setlist?: Occasion | undefined;
  /** Va en ese orden. */
  onOrder?: (which: string | undefined) => Promise<void>;
  /** Eligieron otro tono o tempo. */
  onManner?: (manner: Manner) => void;
  /** Es para ensayarla en casa. */
  rehearsal?: Rehearsal;
  /** Dónde se la ensaya. */
  rehearse?: string;
}

/** El modo pianista con una canción suelta. */
export function LiveScreen(props: LiveScreenProps) {
  const { home = false, saved, which, onOrder, ...song } = props;
  const [program] = useState(() => new Program());
  const desk = useDesk(program, home, props.rehearsal && "rehearsal");
  /** El que se elija acá vale para esta vez: al volver a entrar, va como siempre. */
  const [orders, setOrders] = useState({ saved, which });
  return (
    <LiveSong
      {...song}
      {...orders}
      onOrders={async (saved, which) => {
        setOrders({ saved, which });
        await onOrder?.(which);
      }}
      program={program}
      desk={desk}
      home={home}
    />
  );
}
