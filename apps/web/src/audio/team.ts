import { Media } from "./media";

/** Más hilos que estos se estorban entre ellos, esperando al disco. */
const MOST = 4;

/** Varios hilos que se reparten las pistas. Se prenden cuando hacen falta, y se apagan todos juntos. */
export class Team {
  readonly #signal: AbortSignal | undefined;
  readonly #size: number;
  readonly #media = new Map<number, Media>();
  readonly #leave = () => this.stop();
  #stopped = false;

  /** `most` es para trabajar con menos: hay una canción sonando, o cada uno necesita mucha memoria. */
  constructor(signal?: AbortSignal, most = MOST) {
    this.#signal = signal;
    // Queda libre uno para la pantalla.
    const cores = navigator.hardwareConcurrency || 2;
    this.#size = Math.min(most, Math.max(1, cores - 1));
    signal?.addEventListener("abort", this.#leave, { once: true });
  }

  async #member(index: number): Promise<Media> {
    this.#signal?.throwIfAborted();
    const media = this.#media.get(index) ?? (await Media.start());
    if (this.#stopped) {
      // Se canceló mientras se prendía.
      media.stop();
      this.#signal?.throwIfAborted();
      throw new Error("el trabajo se frenó");
    }
    this.#media.set(index, media);
    return media;
  }

  async run<T>(work: (media: Media) => Promise<T>): Promise<T> {
    return work(await this.#member(0));
  }

  /** Reparte las tareas. Con el primer error que no tiene arreglo, frena a todos. */
  async each<T>(tasks: readonly T[], work: (media: Media, task: T) => Promise<void>) {
    const waiting = [...tasks];
    const help = async (_: unknown, index: number) => {
      const media = await this.#member(index);
      // Con los hilos frenados, las que faltan parecerían pistas que no se pueden leer.
      while (!this.#stopped && waiting.length > 0) await work(media, waiting.shift() as T);
    };
    try {
      await Promise.all(Array.from({ length: Math.min(tasks.length, this.#size) }, help));
      this.#signal?.throwIfAborted();
    } catch (error) {
      this.stop();
      // Los hilos frenados también fallan: lo que importa es que se lo pidieron.
      this.#signal?.throwIfAborted();
      throw error;
    }
  }

  stop() {
    this.#stopped = true;
    this.#signal?.removeEventListener("abort", this.#leave);
    // Pueden no estar todos: cada uno se prende a su tiempo.
    for (const media of this.#media.values()) media.stop();
    this.#media.clear();
  }
}
