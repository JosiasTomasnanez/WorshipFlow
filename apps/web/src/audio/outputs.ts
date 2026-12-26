import { recall, remember } from "../ui/memory";

/**
 * Cuántos canales de salida se usan. Casi siempre dos, izquierda y derecha. Con una consola o una placa enchufada
 * por USB a una compu puede haber muchos más, y entonces cada cosa sale por el suyo.
 *
 * Hay que elegirlo: algunos equipos dicen tener ocho y son los parlantes de un cine.
 */
const SPREAD = "salidas";
/** Más que estos no maneja ningún navegador. */
const MOST = 32;
/** Cuánto vale lo que se miró, en milisegundos: la consola se puede enchufar en cualquier momento. */
const FRESH = 1000;

export const isSpread = () => recall(SPREAD) === true;
export const setSpread = (on: boolean) => remember(SPREAD, on ? true : null);

/** Los canales van de a dos. */
export const usable = (most: number) => Math.max(2, Math.min(MOST, most) & ~1);

const open = new Set<AudioContext>();
let seen = { count: 2, until: 0 };

/** Los que se usan ahora, o los que se usarían si se prendiera el sonido. */
export function outputs(): number {
  if (!isSpread()) return 2;
  const [context] = open;
  if (context) return context.destination.channelCount;
  const now = performance.now();
  if (now >= seen.until) seen = { count: look(), until: now + FRESH };
  return seen.count;
}

function look(): number {
  try {
    const probe = new AudioContext();
    const count = usable(probe.destination.maxChannelCount);
    void probe.close();
    return count;
  } catch {
    return 2;
  }
}

/** Prepara una salida recién abierta para usar todos los canales, si así lo eligieron. */
export function widen(context: AudioContext) {
  const { destination } = context;
  const count = isSpread() ? usable(destination.maxChannelCount) : 2;
  if (count > 2) {
    destination.channelCount = count;
    // Cada canal es un cable: que no los mezcle como si fueran los parlantes de un cine.
    destination.channelInterpretation = "discrete";
  }
  open.add(context);
  context.addEventListener("statechange", () => {
    if (context.state === "closed") open.delete(context);
  });
}
