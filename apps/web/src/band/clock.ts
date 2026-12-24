/** Una vez que se le preguntó la hora al equipo que dirige. Todo en milisegundos. */
export interface Reading {
  /** Cuándo salió la pregunta y cuándo volvió la respuesta, con el reloj de acá. */
  sent: number;
  back: number;
  /** La hora de allá cuando la contestó. */
  there: number;
}

/** Cuántas se tienen en cuenta. Alguna viaja sin esperar nada, aunque el wifi esté cargado. */
const KEPT = 24;
/** Si se contradicen por más que esto, uno de los dos relojes se frenó: lo de antes ya no sirve. */
const APART = 40;

/**
 * El reloj del equipo que dirige, visto desde este.
 *
 * Cada respuesta pone un límite de cada lado: la hora de allá se leyó después de que saliera la pregunta y
 * antes de que volviera. El más ajustado de cada lado lo pone el mensaje que menos esperó en el camino, y
 * no hace falta que sea el mismo a la ida que a la vuelta.
 */
export class SharedClock {
  /** Entre cuánto y cuánto le puede llevar el de allá al de acá, según cada una. */
  #bounds: { least: number; most: number }[] = [];

  add({ sent, back, there }: Reading) {
    const bound = { least: there - back, most: there - sent };
    const { least, most } = this.#tightest();
    if (bound.least > most + APART || bound.most < least - APART) this.#bounds = [];
    this.#bounds.push(bound);
    if (this.#bounds.length > KEPT) this.#bounds.shift();
  }

  #tightest() {
    return {
      least: Math.max(...this.#bounds.map(({ least }) => least)),
      most: Math.min(...this.#bounds.map(({ most }) => most)),
    };
  }

  /** Cuántas respuestas hay. */
  get readings(): number {
    return this.#bounds.length;
  }

  /** Cuánto le lleva el reloj de allá al de acá. Sin ninguna respuesta no se sabe. */
  get ahead(): number | null {
    const { least, most } = this.#tightest();
    return this.#bounds.length > 0 ? (least + most) / 2 : null;
  }

  /** Lo más que puede estar errado. */
  get doubt(): number {
    const { least, most } = this.#tightest();
    return Math.max(0, most - least) / 2;
  }
}
