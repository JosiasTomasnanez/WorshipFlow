import { isApple } from "../ui/device";
import type { MidiState } from "./midi";

/** Por qué todavía no se puede usar lo MIDI, o qué hay que hacer. Con `null`, ya se puede. */
export function midiTrouble(state: MidiState, instead: string): string | null {
  if (state === "unable") {
    return isApple(navigator.userAgent, navigator.maxTouchPoints)
      ? `En un iPhone o un iPad, y en Safari, no se puede. ${instead}`.trim()
      : "Este navegador no puede. Con Chrome o con Edge, sí.";
  }
  if (state === "refused") {
    return "El equipo no dio permiso. Se lo podés dar en los ajustes del navegador, al lado de la dirección.";
  }
  return null;
}
