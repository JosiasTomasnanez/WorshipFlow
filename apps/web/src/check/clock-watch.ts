/** Un atraso menor a esto es ruido de la medición. */
const NOISE = 0.008;
const WINDOW = 1;

/**
 * Descubre cortes que el motor no puede ver.
 *
 * Si el equipo no llega a tiempo, la placa de sonido repite o calla un pedazo y el reloj del audio
 * queda atrasado para siempre respecto del reloj del equipo. Midiendo los dos se sabe cuánto faltó.
 */
export class ClockWatch {
  #windows: number[] = [];
  #ends = Number.NEGATIVE_INFINITY;

  /** Los dos relojes, en segundos, leídos en el mismo momento. */
  add(wall: number, audio: number) {
    const lag = wall - audio;
    if (wall >= this.#ends) {
      this.#ends = wall + WINDOW;
      this.#windows.push(lag);
    } else {
      // El reloj del audio avanza a los saltitos: el atraso real es el menor de cada segundo.
      const last = this.#windows.length - 1;
      this.#windows[last] = Math.min(this.#windows[last] as number, lag);
    }
  }

  /** Segundos de audio que no llegaron a sonar. */
  lost(): number {
    let lost = 0;
    for (const [index, lag] of this.#windows.entries()) {
      const before = this.#windows[index - 1];
      if (before !== undefined && lag - before > NOISE) lost += lag - before;
    }
    return lost;
  }
}
