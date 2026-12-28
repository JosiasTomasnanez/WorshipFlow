/**
 * El reloj MIDI: veinticuatro pulsos por negra, para que lo que esté enchufado siga el tempo de la canción. Es lo que
 * usan un delay, un arpegiador o unas luces para ir al golpe.
 *
 * Como los demás avisos, sale con la hora exacta y un poco antes.
 */
import { forward } from "../band/forward";
import type { Song } from "../song/demo";
import type { Source } from "./look";
import { midi } from "./midi";
import { beatFrames, beatStart, MARGIN } from "./pulse";
import { savedSignals } from "./signals";

const PULSE = [0xf8];
const START = [0xfa];
const STOP = [0xfc];

/** En una negra. Un golpe puede ser de corchea, o de blanca. */
const PER_QUARTER = 24;
/** Con qué detalle se mira adónde va la canción, en milisegundos. */
const STEP = 10;
/** Hasta dónde se mira para adelante. Con otra ventana adelante, se puede mirar una sola vez por segundo. */
const LEAST = 40;
const MOST = 1500;
const SPARE = 1.5;
/**
 * Cuánto se le cree a cada medida. Dónde va el sonido se sabe con uno o dos milisegundos de error, y a un aparato que
 * cuenta pulsos eso le movería el tempo todo el tiempo.
 */
const TRUST = 0.1;

interface Output {
  send(to: string, message: readonly number[], at: number): void;
}

interface Pulse {
  frame: number;
  /** Cuál de los del golpe es. El primero cae justo en él. */
  index: number;
  /** Cuadros hasta el que sigue. */
  length: number;
}

/** Los pulsos que se oyen después de `from`, y hasta `to`. Antes de `entry` va la cuenta, con el tempo de esa parte. */
export function pulsesIn(song: Song, from: number, to: number, entry: number): Pulse[] {
  const per = (PER_QUARTER * 4) / song.beatUnit;
  const found: Pulse[] = [];
  for (let here = from; ; ) {
    const counting = here < entry - MARGIN;
    const start = counting ? entry : beatStart(song, here);
    const length = beatFrames(song, start) / per;
    const step = Math.floor((here - start) / length + 1e-6) + 1;
    here = start + step * length;
    if (here > to) return found;
    found.push({ frame: here, index: ((step % per) + per) % per, length });
  }
}

export class Ticker {
  readonly #output: Output;
  readonly #to: () => string | null;
  #song: Song | null = null;
  /** A quién se le está mandando. */
  #told: string | null = null;
  /** Hasta cuándo ya se miró. */
  #seen = 0;
  #last = 0;
  #sent: { at: number; index: number } | null = null;
  /** Ya se le dijo que arranque. */
  #rolling = false;

  constructor(output: Output, to: () => string | null) {
    this.#output = output;
    this.#to = to;
  }

  /** Eligieron a quién mandárselo. */
  get wanted(): boolean {
    return this.#to() !== null;
  }

  /** La canción que está en escena. Con `null` no hay ninguna. */
  show(song: Song | null, now: number) {
    this.#halt(now);
    this.#song = song;
  }

  /** Va en cada cuadro de pantalla, y cada tanto si la pantalla no se dibuja. `now` es la hora de la página. */
  tick(source: Source | null, now: number) {
    const gap = Math.min(MOST, Math.max(LEAST, (now - this.#last) * SPARE));
    this.#last = now;
    const song = this.#song;
    const to = this.#to();
    if (!song || !source || to === null) return;
    this.#told = to;
    const { status, heard, still } = source;
    if (status.phase === "stopped") return this.#halt(now);
    // El motor todavía no contestó: adónde va, no se sabe.
    if (still) return;
    const rate = song.timeline.sampleRate / 1000;
    const end = now + gap;
    for (let at = Math.max(now, this.#seen); at < end; ) {
      const until = Math.min(end, at + STEP);
      const then = forward(song.timeline, { status, heard }, (until - now) * rate);
      if (then.status.phase === "stopped") return this.#halt(until);
      const { entry } = then.status;
      const from = then.heard - (until - at) * rate;
      for (const { frame, index, length } of pulsesIn(song, from, then.heard, entry)) {
        const begins = index === 0 && frame > entry - 2 * MARGIN;
        this.#pulse(song, index, until - (then.heard - frame) / rate, length / rate, begins);
      }
      at = until;
      this.#seen = until;
    }
  }

  /** `measured` es cuándo tendría que caer, y `length` los milisegundos hasta el que sigue. */
  #pulse(song: Song, index: number, measured: number, length: number, begins: boolean) {
    const per = (PER_QUARTER * 4) / song.beatUnit;
    let at = measured;
    if (this.#sent) {
      // Entre una mirada y otra pudo quedar alguno en el medio, y quien los cuenta los necesita a todos.
      const missing = (index - this.#sent.index - 1 + 2 * per) % per;
      // Este ya salió: la medida se corrió apenas para atrás, y se lo ve dos veces.
      if (missing > per / 2) return;
      const due = this.#sent.at + length * (missing + 1);
      if (Math.abs(measured - due) < length) at = due + (measured - due) * TRUST;
      const gap = (at - this.#sent.at) / (missing + 1);
      for (let left = missing; left > 0; left--) this.#say(PULSE, at - left * gap);
    }
    if (begins && !this.#rolling) {
      this.#say(START, at);
      this.#rolling = true;
    }
    this.#say(PULSE, at);
    this.#sent = { at, index };
  }

  #halt(now: number) {
    if (this.#rolling) this.#say(STOP, Math.max(now, this.#sent?.at ?? 0));
    this.#rolling = false;
    this.#sent = null;
  }

  #say(message: readonly number[], at: number) {
    this.#output.send(this.#told ?? "", message, at);
  }
}

/** El de esta app. */
export const ticker = new Ticker(midi, () => savedSignals().clock);
