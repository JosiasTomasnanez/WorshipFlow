import type { Status, Timeline } from "../audio/protocol";
import type { Source } from "../live/look";
import { forward } from "./forward";
import type { Now } from "./wire";

/** Una diferencia más chica que esta no se ve, en milisegundos. */
const SLACK = 12;
/** Cada cuánto se avisa igual, aunque no haya cambiado nada. */
const EVERY = 2000;
/** Con cuántas lecturas se sigue al reloj de audio. */
const KEPT = 60;
/** Si salta más que esto, en milisegundos, es otro reloj, o estuvo frenado. */
const LEAP = 100;

/** Todo lo que se sabe además de por dónde va. Un salto pedido se reconoce por dónde cae. */
const plans = ({ status, still, intent }: Pick<Source, "status" | "still" | "intent">) => {
  const { phase, position, entry, pending, queued, looping, ending, lowered }: Status = status;
  const falls = pending?.lead == null ? null : Math.round(position + pending.lead);
  const jump = pending && [pending.target, falls, pending.looped];
  return JSON.stringify([phase, entry, jump, queued, looping, ending, lowered, still, intent]);
};

/**
 * Decide cuándo hace falta avisar por dónde va la canción. Los demás la siguen solos: si lo que van a mostrar
 * está bien, no se les dice nada, y así un wifi lento no se nota.
 */
export class Announcer {
  #last: Now | null = null;
  #ahead: number[] = [];

  /** Se sumó alguien, que todavía no sabe nada. */
  forget() {
    this.#last = null;
  }

  /** Lo que hay que mandar, o `null` si ya lo saben. `at` es la hora del reloj compartido. */
  next(source: Source, timeline: Timeline, song: number, at: number): Now | null {
    const { status, intent, still } = source;
    const rate = timeline.sampleRate / 1000;
    const behind = this.#behind(source, at) * rate;
    const heard = still ? source.heard : status.position - behind;
    const last = this.#last;
    if (last?.song === song && at - last.at < EVERY) {
      const told = last.still ? last : forward(timeline, last, (at - last.at) * rate);
      const known = plans({ status: told.status, still: last.still, intent: last.intent });
      if (known === plans(source) && Math.abs(told.heard - heard) < SLACK * rate) return null;
    }
    this.#last = { type: "now", song, at, status, heard, still, intent };
    return this.#last;
  }

  /**
   * Milisegundos que faltan para oír lo último que calculó el motor. El reloj de audio avanza de a saltos, de
   * hasta 25 milisegundos: el que acaba de saltar es el único que está al día, y los demás se comparan con él.
   */
  #behind({ status, time }: Source, at: number): number {
    const ahead = time * 1000 - at;
    if (Math.abs(ahead - Math.max(...this.#ahead)) > LEAP) this.#ahead = [];
    this.#ahead.push(ahead);
    if (this.#ahead.length > KEPT) this.#ahead.shift();
    return status.time * 1000 - (at + Math.max(...this.#ahead));
  }
}
