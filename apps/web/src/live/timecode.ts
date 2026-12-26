/**
 * El código de tiempo para las luces: una señal que dice por qué segundo va la canción. La hace el motor, pegada a la
 * grabación. Acá está qué se elige: por qué canal sale, a qué paso y con cuánto volumen.
 */
import { PACES, type Pace, type Timecode } from "../audio/protocol";
import { recall, remember } from "../ui/memory";

export interface CodeSettings {
  on: boolean;
  /** Contando desde cero. Los dos primeros no: son los del click y la voz guía. */
  channel: number;
  pace: Pace;
  loud: Loud;
}

/** Cada consola de luces la espera distinta: con el volumen de una salida común, o más baja. */
const LOUDS = { low: 0.1, middle: 0.3, high: 0.7 } as const;
export type Loud = keyof typeof LOUDS;

const FIRST = 2;
const KEY = "código de tiempo";

/** Los canales por los que puede salir. */
export const codeChannels = (outputs: number) =>
  Array.from({ length: Math.max(0, outputs - FIRST) }, (_, index) => FIRST + index);

/** Lo guardado puede ser de otra versión: lo que no sirve queda como siempre. */
export function savedCode(outputs: number): CodeSettings {
  const saved = recall(KEY);
  const found = (typeof saved === "object" && saved ? saved : {}) as Record<string, unknown>;
  const channel = codeChannels(outputs).find((one) => one === found.channel);
  return {
    // Con otra consola, más chica, no se elige otro canal: podría ser el de los parlantes.
    on: found.on === true && channel !== undefined,
    channel: channel ?? outputs - 1,
    pace: PACES.find((one) => one === found.pace) ?? "30",
    loud: (Object.keys(LOUDS) as Loud[]).find((one) => one === found.loud) ?? "middle",
  };
}

export const saveCode = (code: CodeSettings): boolean => remember(KEY, code);

/** El canal que se queda con la señal: por ahí no puede salir nada más, ni al revés. */
export function codeChannel(outputs: number): number | null {
  const { on, channel } = savedCode(outputs);
  return on ? channel : null;
}

/** Lo que tiene que mandar una canción que empieza a esa hora. */
export function codeFor(outputs: number, hour: number | undefined): Timecode | null {
  const { on, channel, pace, loud } = savedCode(outputs);
  if (!on || hour === undefined) return null;
  return { channel, pace, gain: LOUDS[loud], hour: hour % 24 };
}

/** «03:00:00:00», como la muestra una consola de luces. */
export const hourText = (hour: number) => `${String(hour).padStart(2, "0")}:00:00:00`;
