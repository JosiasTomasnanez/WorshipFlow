/** La voz guía grabada por el equipo: qué palabras hacen falta, y las que ya están. */
import { withoutSong } from "../song/arrangement";
import { Shelf } from "../song/store";
import { plainName, type Wording, wordingOf } from "./names";
import { LEAD } from "./settle";
import type { Voice } from "./speech";

/** A cuántos cuadros por segundo se guarda. Para una voz alcanza. */
export const RATE = 24_000;

export interface OwnWord {
  /** Lo que dice: es la clave con la que se la busca. */
  id: string;
  /** Ya acomodada, a `RATE` cuadros por segundo. */
  samples: Int16Array;
}

export const ownWords = new Shelf<OwnWord>("voz", (words) => words);

/** Contar hasta cuatro se usa siempre. Hasta doce, solo con un compás así de largo. */
const ALWAYS = 4;
const NUMBERS = [
  ...["Uno", "Dos", "Tres", "Cuatro", "Cinco", "Seis"],
  ...["Siete", "Ocho", "Nueve", "Diez", "Once", "Doce"],
];
/** Los nombres de siempre, para quien todavía no cargó canciones. */
const USUAL = [
  ...["Intro", "Verso 1", "Verso 2", "Verso 3", "Pre-coro", "Coro", "Puente"],
  ...["Interludio", "Instrumental", "Espontáneo", "Final"],
];

export interface Wanted {
  numbers: readonly Wording[];
  /** Las que aparecen en alguna canción, desde la que más se usa. */
  used: readonly Wording[];
  /** Otras que suelen hacer falta. */
  others: readonly Wording[];
}

/** Qué conviene grabar. De cada canción, cómo se llaman sus partes y cuántos golpes tiene el compás. */
export function wanted(
  songs: readonly { parts: readonly string[]; beatsPerBar: number }[],
): Wanted {
  const most = Math.max(ALWAYS, ...songs.map(({ beatsPerBar }) => beatsPerBar));
  const counts = new Map<string, { wording: Wording; songs: number }>();
  for (const { parts } of songs) {
    const own = new Map(parts.flatMap((name) => pair(wordingOf(name))));
    for (const [key, wording] of own) {
      counts.set(key, { wording, songs: (counts.get(key)?.songs ?? 0) + 1 });
    }
  }
  const used = [...counts.values()]
    .sort((one, other) => other.songs - one.songs)
    .map(({ wording }) => wording);
  return {
    numbers: NUMBERS.slice(0, most).map((name, index) => ({
      key: String(index + 1),
      name,
      known: true,
    })),
    used,
    others: USUAL.flatMap((name) => wordingOf(name) ?? []).filter(({ key }) => !counts.has(key)),
  };
}

const pair = (wording: Wording | null): [string, Wording][] =>
  wording ? [[wording.key, wording]] : [];

/** Entre una y otra, para que al cambiarles la frecuencia no se mezclen. */
const GAP = Math.round(0.05 * RATE);

/** Las palabras grabadas, juntas como las de la app: dónde está cada una, y un sonido que se abre igual. */
export function bound(words: readonly OwnWord[]): { voice: Voice; sound: ArrayBuffer } {
  const places: Record<string, readonly [number, number]> = {};
  let length = GAP;
  for (const { id, samples } of words) {
    places[id] = [length, samples.length];
    length += samples.length + GAP;
  }
  const all = new Int16Array(length);
  for (const { id, samples } of words) all.set(samples, places[id]?.[0]);
  return { voice: { rate: RATE, lead: Math.round(LEAD * RATE), words: places }, sound: wave(all) };
}

/** Un WAV de un canal: el navegador lo pasa a la frecuencia que haga falta mejor que nosotros. */
export function wave(samples: Int16Array, rate = RATE): ArrayBuffer {
  const file = new ArrayBuffer(44 + samples.byteLength);
  const view = new DataView(file);
  const mark = (at: number, text: string) => {
    for (const [index, letter] of [...text].entries()) {
      view.setUint8(at + index, letter.charCodeAt(0));
    }
  };
  mark(0, "RIFF");
  view.setUint32(4, 36 + samples.byteLength, true);
  mark(8, "WAVEfmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, rate, true);
  view.setUint32(28, rate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  mark(36, "data");
  view.setUint32(40, samples.byteLength, true);
  // Los números de un WAV van con el byte chico primero, como los de cualquier equipo de hoy.
  new Int16Array(file, 44).set(samples);
  return file;
}

export const toInt16 = (samples: Float32Array): Int16Array =>
  Int16Array.from(samples, (one) => Math.round(Math.max(-1, Math.min(1, one)) * 32_767));

/** Con cuál de las grabadas se anuncia una parte, si alguna sirve. */
export const ownFor = (name: string, has: (word: string) => boolean): string | null => {
  const exact = [name, withoutSong(name)].map((one) => plainName(one.replace(/\s+/g, " ").trim()));
  return exact.find(has) ?? null;
};
