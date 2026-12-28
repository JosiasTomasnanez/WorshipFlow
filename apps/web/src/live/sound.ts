import { openAudio } from "../audio/context";
import { Pad } from "../audio/pad";

/**
 * Las salidas de audio y el pad, que siguen abiertos aunque cambie la canción. Hay una salida por cada
 * frecuencia: así ninguna se convierte, y dos distintas pueden sonar a la vez.
 */
export class Sound {
  readonly pad: Pad;
  readonly #outputs = new Map<number, AudioContext>();

  /** Hay que crearlo directamente desde un toque: si no, el navegador no lo deja sonar. */
  constructor(rates: readonly [number, ...number[]]) {
    for (const rate of rates) this.output(rate);
    this.pad = new Pad(this.output(rates[0]));
  }

  output(sampleRate: number): AudioContext {
    const known = this.#outputs.get(sampleRate);
    if (known) return known;
    const context = openAudio(sampleRate);
    this.#outputs.set(sampleRate, context);
    return context;
  }

  /** Vuelve a sonar si el sistema había pausado el audio. */
  wake() {
    for (const context of this.#outputs.values()) {
      // Durante una llamada no se puede: se prueba de nuevo con el próximo toque.
      if (context.state !== "running") context.resume().catch(() => {});
    }
  }

  close() {
    for (const context of this.#outputs.values()) void context.close();
  }
}

type Clock = Pick<AudioContext, "currentTime" | "getOutputTimestamp">;

/** Qué instante de esa salida se está oyendo, y cuándo es eso para el equipo. En segundos. */
function heard(clock: Clock): [heard: number, now: number] {
  const { contextTime = 0, performanceTime = 0 } = clock.getOutputTimestamp?.() ?? {};
  // Recién abierta todavía no lo sabe.
  if (!performanceTime) return [clock.currentTime, performance.now() / 1000];
  return [contextTime, performanceTime / 1000];
}

/** El mismo instante en el reloj de otra salida: cada una cuenta desde que se abrió. */
export function across(time: number, from: Clock, to: Clock): number {
  if (from === to) return time;
  const [mine, now] = heard(from);
  const [other, then] = heard(to);
  return other + (time - mine) + (now - then);
}
