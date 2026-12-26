import { ClockWatch } from "../audio/clock-watch";
import { isAmple, setAmple } from "../audio/reserve";
import { recall, remember } from "../ui/memory";

/** Los cortes que hubo tocando. */
export interface Cuts {
  /** Veces que el equipo no llegó a darle sonido a la placa: se corta todo. */
  sound: number;
  /** Veces que no llegó a leer las pistas: se calla la banda y el click sigue. */
  tracks: number;
}

/** Los de este equipo desde que prepara el sonido así, y en cuántos segundos de música. */
export interface History extends Cuts {
  played: number;
  ample: boolean;
}

const HISTORY = "cortes";
const NONE: Cuts = { sound: 0, tracks: 0 };
/** Uno suelto le pasa a cualquiera, por ejemplo al enchufar un cable. */
const TOO_MANY = 2;
/** Lo que falta de más no es un corte: el equipo estuvo dormido. En segundos. */
const ASLEEP = 3;

export function cutHistory(): History {
  const saved = recall(HISTORY) as Partial<History> | null;
  const number = (value: unknown) => (typeof value === "number" && value >= 0 ? value : 0);
  return {
    sound: number(saved?.sound),
    tracks: number(saved?.tracks),
    played: number(saved?.played),
    ample: saved?.ample === true,
  };
}

/** Lo que hay que mirar de la canción que suena. */
export interface Heard {
  context: AudioContext;
  dropouts: number;
}

/** Cuenta los cortes desde que se prendió el sonido, y si son varios hace que la próxima se prepare más. */
export class CutWatch {
  /** Los que todavía no le contamos a nadie. */
  #news = NONE;
  #clock: ClockWatch | null = null;
  #context: AudioContext | null = null;
  #dropouts: { of: Heard; count: number } | null = null;
  #since = 0;
  /** Los de la placa, desde que se prendió. */
  #sound = 0;
  /** Con esto se abrió la salida que está sonando. */
  #ample = isAmple();

  /** Va en cada cuadro de pantalla. Sin nada sonando recibe `null`. */
  look(heard: Heard | null) {
    if (heard?.context.state !== "running") return this.#rest();
    const now = performance.now() / 1000;
    const { context, dropouts } = heard;
    if (!this.#clock || context !== this.#context) {
      this.#rest();
      this.#clock = new ClockWatch(context.baseLatency);
      this.#context = context;
      this.#since = now;
    }
    this.#clock.add(now, context.currentTime);
    const before = this.#dropouts?.of === heard ? this.#dropouts.count : dropouts;
    this.#dropouts = { of: heard, count: dropouts };
    const sound = this.#clock.take().filter((gap) => gap < ASLEEP).length;
    const tracks = Math.max(0, dropouts - before);
    if (sound + tracks > 0) this.#count({ sound, tracks }, now);
  }

  #count({ sound, tracks }: Cuts, now: number) {
    this.#news = { sound: this.#news.sound + sound, tracks: this.#news.tracks + tracks };
    this.#sound += sound;
    this.#save({ sound, tracks }, now);
    if (this.#sound >= TOO_MANY && !isAmple()) setAmple(true);
  }

  #save({ sound, tracks }: Cuts, now: number) {
    const ample = this.#ample;
    const last = cutHistory();
    // Lo que se sabía de cuando preparaba otra cantidad no dice cómo anda ahora.
    const before = last.ample === ample ? last : { ...NONE, played: 0 };
    const played = before.played + (now - this.#since);
    this.#since = now;
    const all = { sound: before.sound + sound, tracks: before.tracks + tracks, played, ample };
    remember(HISTORY, all);
  }

  /** Dejó de sonar. */
  #rest() {
    if (!this.#clock) return;
    this.#save(NONE, performance.now() / 1000);
    this.#clock = null;
    this.#context = null;
    this.#dropouts = null;
  }

  /** Se abrió otra salida de audio, con lo que haya que preparar ahora. */
  renew() {
    this.#rest();
    this.#sound = 0;
    this.#ample = isAmple();
    this.#news = NONE;
  }

  /** Lo que conviene contarle a quien toca. `null` si no pasó nada que valga la pena. */
  get news(): (Cuts & { better: boolean }) | null {
    const { sound, tracks } = this.#news;
    if (sound + tracks < TOO_MANY) return null;
    // Todavía queda algo por hacer: prender el sonido de nuevo.
    return { sound, tracks, better: isAmple() && !this.#ample };
  }

  /** Ya lo leyeron. */
  dismiss() {
    this.#news = NONE;
  }
}
