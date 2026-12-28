/** Cuándo se manda cada aviso por MIDI, para que llegue justo aunque la app esté atrás de otra ventana. */
import { forward } from "../band/forward";
import type { Song } from "../song/demo";
import { look, type Source } from "./look";
import { midi } from "./midi";
import { MARGIN } from "./pulse";
import {
  between,
  type Cue,
  cueAt,
  press,
  type Sheet,
  type Signals,
  savedSignals,
  sheetOf,
} from "./signals";

/** Con qué detalle se busca el momento, en milisegundos. Es menos que un cuadro de pantalla. */
const STEP = 10;
/**
 * Hasta dónde se mira para adelante: un poco más de lo que pasa entre una vez y la otra. Con otra ventana adelante,
 * el navegador puede dejar mirar una sola vez por segundo. Más lejos no: si justo tocan algo, ya estaría avisado.
 */
const LEAST = 40;
const MOST = 1500;
const SPARE = 1.5;
/** Lo que se deja entre una nota y la otra: hay programas que no llegan a abrir la canción para pasar la letra. */
const APART = 30;
/** Cuánto dura apretada. */
const HELD = 50;

interface Output {
  send(to: string, message: readonly number[], at: number): void;
}

/** Lo que está en escena, para avisarlo. */
export interface Performed {
  song: Song;
  /** La misma, entera y como se grabó: de ahí salen los números de las diapositivas. */
  whole: Song;
  /** Su lugar en el repertorio, desde 1. */
  place: number | null;
}

export class Signaler {
  readonly #output: Output;
  readonly #signals: () => Signals;
  #sheet: Sheet | null = null;
  #told: Cue | null = null;
  /** Hasta cuándo ya se miró. */
  #seen = 0;
  #last = 0;

  constructor(output: Output, signals: () => Signals) {
    this.#output = output;
    this.#signals = signals;
  }

  /** Eligieron a quién avisarle. */
  get wanted(): boolean {
    return this.#signals().to !== null;
  }

  /** La canción que está en escena. Con `null` no hay ninguna: lo último que se avisó, queda. */
  show(performed: Performed | null) {
    this.#sheet = performed && sheetOf(performed.song, performed.whole, performed.place);
    if (this.#told) this.#told = { ...this.#told, part: null };
    this.#seen = 0;
  }

  /** Va en cada cuadro de pantalla, y cada tanto si la pantalla no se dibuja. `now` es la hora de la página. */
  tick(source: Source | null, now: number) {
    const signals = this.#signals();
    const gap = Math.min(MOST, Math.max(LEAST, (now - this.#last) * SPARE));
    this.#last = now;
    if (!this.#sheet || !source || signals.to === null) return;
    const { song } = this.#sheet;
    const { status, heard, intent, still } = source;
    const rate = song.timeline.sampleRate / 1000;
    for (let at = Math.max(now, this.#seen); at <= now + gap; at += STEP) {
      const then = still
        ? { status, heard }
        : forward(song.timeline, { status, heard }, (at - now) * rate);
      const cue = cueAt(this.#sheet, look(song, then.status, then.heard, intent), then.heard);
      // El motor ya está en la parte nueva, pero lo que se oye todavía es lo de antes.
      if (then.heard + MARGIN < then.status.entry) cue.part = this.#told?.part ?? null;
      this.#say(cue, signals, at);
      this.#seen = at + STEP;
      if (still) break;
    }
  }

  #say(cue: Cue, signals: Signals, at: number) {
    const notes = between(this.#told, cue, signals);
    this.#told = cue;
    for (const [index, { note, force }] of notes.entries()) {
      const [down, up] = press(note, force, signals.channel);
      const when = at + index * APART;
      this.#output.send(signals.to ?? "", down, when);
      this.#output.send(signals.to ?? "", up, when + HELD);
    }
  }
}

/** Manda una sola nota ahora mismo, para probar. */
export function knock({ to, channel }: Signals, note: number, force: number) {
  const [down, up] = press(note, force, channel);
  const now = performance.now();
  midi.send(to ?? "", down, now);
  midi.send(to ?? "", up, now + HELD);
}

/** El de esta app. Se pregunta cada vez qué eligieron: lo pueden cambiar con una canción abierta. */
export const signaler = new Signaler(midi, savedSignals);
