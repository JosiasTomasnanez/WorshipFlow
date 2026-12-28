/** Un atraso menor a esto es ruido de la medición. */
const NOISE = 0.008;
/** Con cada tramo se mide una vez. Dura un segundo, o lo que haga falta para mirar varias veces. */
const WINDOW = 1;
const LOOKS = 8;
/** Los tramos que tienen que pasar para estar seguros de que lo que falta no vuelve. */
const PROOF = 3;

/**
 * Descubre cortes que el motor no puede ver.
 *
 * Si el equipo no llega a tiempo, la placa de sonido repite o calla un pedazo y el reloj del audio
 * queda atrasado para siempre respecto del reloj del equipo. Midiendo los dos se sabe cuánto faltó.
 */
export class ClockWatch {
  readonly #noise: number;
  /** El menor atraso de cada tramo que todavía puede ser una falsa alarma. */
  readonly #recent: number[] = [];
  #lag: number | null = null;
  #lost = 0;
  #news: number[] = [];
  #least = Number.POSITIVE_INFINITY;
  #looks = 0;
  #ends = 0;

  /** `step` es de a cuánto avanza el reloj del audio, en segundos: con pasos grandes se mide peor. */
  constructor(step = 0) {
    this.#noise = Math.max(NOISE, step / 8);
  }

  /** Los dos relojes, en segundos, leídos en el mismo momento. */
  add(wall: number, audio: number) {
    if (this.#looks >= LOOKS && wall >= this.#ends) this.#close();
    if (this.#looks === 0) this.#ends = wall + WINDOW;
    // El reloj del audio avanza a los saltitos: el atraso real es el menor de cada tramo.
    this.#least = Math.min(this.#least, wall - audio);
    this.#looks++;
  }

  #close() {
    this.#recent.push(this.#least);
    this.#least = Number.POSITIVE_INFINITY;
    this.#looks = 0;
    if (this.#recent.length <= PROOF) return;
    // Lo que faltó no vuelve. Si más adelante el atraso es menor, no faltó nada: el equipo estaba
    // ocupado con la pantalla y se llegó tarde a mirar.
    const lag = Math.min(...this.#recent);
    const gap = this.#gap(this.#lag, lag);
    if (gap > 0) this.#news.push(gap);
    this.#lost += gap;
    this.#lag = lag;
    this.#recent.shift();
  }

  #gap = (before: number | null, lag: number) =>
    before !== null && lag - before > this.#noise ? lag - before : 0;

  /** Los cortes que se confirmaron desde la última vez que se preguntó, en segundos. */
  take(): readonly number[] {
    const news = this.#news;
    this.#news = [];
    return news;
  }

  /** Segundos de audio que no llegaron a sonar, contando lo que todavía no se terminó de confirmar. */
  lost(): number {
    const recent = this.#looks > 0 ? [...this.#recent, this.#least] : this.#recent;
    let lost = this.#lost;
    let before = this.#lag;
    // El último tramo confirma al anterior, pero a él no lo confirma nadie.
    for (let from = 0; from < recent.length - 1; from++) {
      const lag = Math.min(...recent.slice(from));
      lost += this.#gap(before, lag);
      before = lag;
    }
    return lost;
  }
}
