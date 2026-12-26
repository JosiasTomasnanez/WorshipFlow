import { useEffect, useRef } from "react";
import { keyFor } from "./keys";
import { midi } from "./midi";
import { savedPedals } from "./pedals";
import { savedSignals, toldOf } from "./signals";

/** Una tecla, un pedal o un botón MIDI. Lo que llega por MIDI no trae `event`. */
export type OnPress = (press: string, event: KeyboardEvent | null) => void;

/** Avisa de todo lo que se aprieta, venga de donde venga. */
export function usePresses(onPress: OnPress) {
  const latest = useRef(onPress);
  latest.current = onPress;
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const key = keyFor(event);
      if (key) latest.current(key, event);
    };
    addEventListener("keydown", onKey);
    const stop = midi.listen((press) => latest.current(press, null));
    return () => {
      removeEventListener("keydown", onKey);
      stop();
    };
  }, []);
}

/** Al tocar, lo MIDI se conecta solo si eligieron algo para eso: si no, preguntaría porque sí. */
export function useOwnMidi() {
  useEffect(() => {
    const chosen = savedPedals().some(({ press }) => press.startsWith("midi "));
    if (chosen || toldOf(savedSignals()).length > 0) midi.connect();
  }, []);
}
