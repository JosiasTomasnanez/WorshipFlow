/** Que todas las canciones suenen parecido: unas vienen grabadas mucho más fuerte que otras. */
import { library, outlinesOf } from "../song/library";
import { loudness } from "../song/medley";
import type { Outlines, Recording } from "../song/recording";
import { evenOut, TRIMS } from "./mix";

/**
 * Dónde quedan todas: lo que suena una canción armada con la banda de la app. Es bastante, y a la vez deja lugar
 * para los golpes más fuertes. Lo grabado en un estudio suele venir más arriba, y baja hasta acá.
 */
export const USUAL = 0.17;
/** De a cuánto se mueve. */
export const NOTCH = 0.05;

/** Dónde queda la perilla para que una canción así suene como todas. La perilla va al cuadrado, como las otras. */
export function trimFor(level: number): number {
  if (level <= 0) return 1;
  const wanted = Math.sqrt(USUAL / level);
  const near = Math.round(wanted / NOTCH) * NOTCH;
  return Math.round(Math.min(TRIMS.most, Math.max(TRIMS.least, near)) * 100) / 100;
}

/** Al cargarla. Si ya la habían acomodado a mano, queda como la dejaron. */
export const evenNew = (recording: Recording, outlines: Outlines) =>
  evenOut(recording.id, trimFor(loudness(recording, outlines)));

/** Para una que ya estaba. Nada, si no es de las cargadas. */
export async function evenTrim(id: string): Promise<number | null> {
  const recording = await library.find(id);
  const level = recording ? loudness(recording, await outlinesOf(id)) : 0;
  return level > 0 ? trimFor(level) : null;
}
