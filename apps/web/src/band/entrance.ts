import type { Status, Timeline } from "../audio/protocol";
import { forward, type Moment } from "./forward";

/** Por dónde se entra, y cuántos cuadros faltan para que suene. */
export interface Entrance {
  frame: number;
  wait: number;
  /** En qué va a andar el otro equipo en ese instante. */
  status: Status;
}

/** Lo que se corre por redondear, en cuadros. */
const SLIP = 2;
/** Si la canción salta justo antes del compás elegido se busca otro, y más veces que estas no puede pasar. */
const TRIES = 16;

/**
 * El primer compás que va a tocar el otro equipo dentro de `least` cuadros o más. Cuenta con los saltos y las
 * repeticiones que ya tenía pedidos: el que toma la posta entra por donde la banda espera. `null` si para
 * entonces ya no va a haber nada sonando.
 */
export function entranceAfter(timeline: Timeline, now: Moment, least: number): Entrance | null {
  let wait = Math.max(0, least);
  for (let turn = 0; turn < TRIES; turn++) {
    const { status, heard } = forward(timeline, now, wait);
    if (status.phase === "stopped" || status.ending) return null;
    // Todavía cuenta: se entra con ellos, y no antes.
    if (heard < status.entry && status.phase === "countIn") {
      const until = wait + status.entry - heard;
      return { frame: status.entry, wait: until, status: forward(timeline, now, until).status };
    }
    const bar = barFrom(timeline, heard - SLIP);
    if (bar === null) return null;
    const until = Math.max(wait, wait + bar - heard);
    const there = forward(timeline, now, until);
    if (Math.abs(there.heard - bar) <= SLIP) {
      return { frame: bar, wait: until, status: there.status };
    }
    // En el medio saltó a otra parte.
    wait = until;
  }
  return null;
}

/** El primer comienzo de compás desde ahí. */
function barFrom({ beats }: Timeline, frame: number): number | null {
  const beat = beats.find((one) => one.downbeat && one.frame >= frame);
  return beat ? Math.round(beat.frame) : null;
}
