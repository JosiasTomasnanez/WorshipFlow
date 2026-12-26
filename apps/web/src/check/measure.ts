import { ClockWatch } from "../audio/clock-watch";
import type { Player } from "../audio/player";
import type { History } from "../live/cuts";
import type { Environment } from "./environment";

/** Un tramo de reproducción, medido. */
export interface Stretch {
  seconds: number;
  /** Veces que el motor se quedó sin pistas. */
  dropouts: number;
  /** Segundos que la placa de sonido no llegó a tocar. */
  lost: number;
  /** Lo menos que hubo de reserva, en segundos. */
  margin: number;
}

export type Ears = "separate" | "swapped" | "mixed" | "silent";

export interface Measurements {
  environment: Environment;
  /** Cuántas veces más rápido que el tiempo real se generaron y guardaron las pistas. */
  speed: number;
  stems: number;
  steady: Stretch;
  jumping: Stretch;
  /** Lo que tardó en estar listo cada salto, en segundos. */
  jumps: readonly number[];
  crashes: number;
  failedStems: number;
  /** Demora entre que se calcula el sonido y se oye, en segundos. */
  latency: number;
  /** Canales de salida que ofrece el equipo. */
  channels: number;
  /** Se midió preparando más sonido por adelantado que lo común. */
  ample: boolean;
  /** Los cortes que hubo antes, tocando. */
  history: History;
  /** Prueba de oído, si se hizo. */
  ears?: Ears;
  /** Cuánto siguió sonando con la pantalla bloqueada, de 0 a 1. */
  locked?: number;
}

export const wait = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    signal?.throwIfAborted();
    const timer = setTimeout(resolve, ms);
    signal?.addEventListener("abort", () => {
      clearTimeout(timer);
      reject(signal.reason);
    });
  });

async function until(condition: () => boolean, limit: number, signal?: AbortSignal) {
  const end = performance.now() + limit;
  while (!condition() && performance.now() < end) await wait(4, signal);
  return condition();
}

/** Mide mientras dura `action`. */
export async function measure(player: Player, action: () => Promise<void>): Promise<Stretch> {
  const watch = new ClockWatch(player.context.baseLatency);
  const look = () => watch.add(performance.now() / 1000, player.context.currentTime);
  const before = player.status().dropouts;
  player.takeLowestMargin();
  const start = performance.now();
  look();
  const timer = setInterval(look, 25);
  try {
    await action();
  } finally {
    clearInterval(timer);
  }
  return {
    seconds: (performance.now() - start) / 1000,
    dropouts: player.status().dropouts - before,
    lost: watch.lost(),
    margin: Math.max(0, player.takeLowestMargin()),
  };
}

/** Pide un salto y devuelve cuánto tardó en estar listo, en segundos. */
export async function timeJump(
  player: Player,
  target: number,
  signal?: AbortSignal,
): Promise<number> {
  const start = performance.now();
  player.jump(target, "beat");
  await until(() => player.status().pending !== null, 1000, signal);
  await until(() => player.status().pending?.lead !== null, 8000, signal);
  return (performance.now() - start) / 1000;
}

export async function waitUntilReady(player: Player, signal?: AbortSignal) {
  if (!(await until(() => player.status().ready, 10_000, signal))) {
    throw new Error("las pistas no llegaron a cargarse");
  }
}
