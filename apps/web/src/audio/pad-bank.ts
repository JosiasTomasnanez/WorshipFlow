import type { PadRequest } from "./pad.worker";
import PadWorker from "./pad.worker?worker";
import { IMITATIONS, type Imitation, type PadSound } from "./pad-sounds";
import { APART, LENGTH, LOWEST, RATE, type Texture } from "./pad-texture";

/** Las notas de un pad, por su lugar desde la más grave. */
export type Bank = ReadonlyMap<number, AudioBuffer>;

/** La nota más grave que se toca como fundamental: un Do. Las otras once van para arriba. */
export const ROOT = 48;

/** De qué nota armada sale una, y a qué velocidad hay que pasarla para que dé justo esa. */
export function nearest(note: number): { zone: number; pace: number } {
  const zone = Math.max(0, Math.round((note - LOWEST) / APART));
  return { zone, pace: 2 ** ((note - LOWEST - zone * APART) / 12) };
}

/** Las que hacen falta para tocarlo en los doce tonos. */
export function zonesOf({ voices }: Imitation): number[] {
  const notes = voices.map(([semitones]) => ROOT + semitones);
  const [from, to] = [nearest(Math.min(...notes)).zone, nearest(Math.max(...notes) + 11).zone];
  return Array.from({ length: to - from + 1 }, (_, n) => from + n);
}

/** Los últimos que se usaron. Cada uno ocupa unos 8 megas: con el que suena y el que viene alcanza. */
const banks = new Map<PadSound, Promise<Bank>>();
const KEPT = 2;

/** Trae uno, que se arma la primera vez. Si falla, la próxima se intenta de nuevo. */
export function bringBank(sound: Exclude<PadSound, "warm">): Promise<Bank> {
  const bank = banks.get(sound) ?? make(IMITATIONS[sound]);
  // Al volver a anotarlo pasa a ser el último.
  banks.delete(sound);
  banks.set(sound, bank);
  bank.catch(() => banks.get(sound) === bank && banks.delete(sound));
  for (const old of [...banks.keys()].slice(0, -KEPT)) banks.delete(old);
  return bank;
}

function make(recipe: Imitation): Promise<Bank> {
  return new Promise((resolve, reject) => {
    const zones = zonesOf(recipe);
    const bank = new Map<number, AudioBuffer>();
    const worker = new PadWorker();
    const fail = () => {
      worker.terminate();
      reject(new Error("no se pudo armar el pad"));
    };
    worker.onerror = fail;
    worker.onmessageerror = fail;
    worker.onmessage = ({ data }: MessageEvent<Texture>) => {
      const buffer = new AudioBuffer({ numberOfChannels: 2, length: LENGTH, sampleRate: RATE });
      data.forEach((side, channel) => {
        buffer.copyToChannel(side, channel);
      });
      bank.set(zones[bank.size] as number, buffer);
      if (bank.size === zones.length) resolve(bank);
    };
    worker.postMessage({ grain: recipe.grain, zones } satisfies PadRequest);
  });
}
