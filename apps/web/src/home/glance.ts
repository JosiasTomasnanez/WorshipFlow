/** Lo que se ve de cada canción en la lista. */
import type { SectionKind } from "../song/demo";
import { mainTempo, pulse } from "../song/grid";
import { NO_TEMPO, type Recording, spanOf, startOf, WAVE } from "../song/recording";
import { isUnnamed } from "../song/suggest";

/** Una parte, tal como va a sonar. */
export interface Played {
  kind: SectionKind;
  bars: number;
  wave: readonly number[];
}

/** Una que no termina ocupa siempre lo mismo, y no tiene nada grabado para dibujar. */
const ENDLESS = { kind: "endless", bars: 2, wave: [], seconds: 0 } as const;

export interface Glance {
  key: string;
  tempo: number;
  /** Lo que dura, con las partes en el orden que armaron. */
  seconds: number;
  parts: readonly Played[];
  /** Lo que conviene mirar antes de tocarla. */
  unready: string | null;
}

export function glance(recording: Recording): Glance {
  const { key, tempo, tempoSource, parts, order, wave } = recording;
  const all = parts.map(({ kind }, part) => {
    const [from, to] = spanOf(recording, part);
    return {
      kind,
      bars: to - from,
      wave: wave.slice(from * WAVE, to * WAVE),
      seconds: startOf(recording, to) - startOf(recording, from),
    };
  });
  const played = order
    ? order.flatMap((item) => (typeof item === "number" ? (all[item] ?? []) : ENDLESS))
    : all;
  return {
    key,
    tempo: Math.round(pulse(mainTempo(tempo) ?? NO_TEMPO)),
    seconds: played.reduce((sum, { seconds }) => sum + seconds, 0),
    parts: played,
    unready:
      tempoSource === "guess"
        ? "Falta el tempo"
        : parts.some(({ name }) => isUnnamed(name))
          ? "Partes sin nombre"
          : null,
  };
}

/** Con más de estas, buscarla escribiendo es más rápido que deslizar la lista. */
export const MANY = 8;

/** Sin acentos ni mayúsculas: apurado, nadie los pone. */
const simple = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

/** Si una canción tiene todo lo que escribieron, en el nombre o en de quién es. */
export function finds(text: string) {
  const words = simple(text).split(/\s+/).filter(Boolean);
  return ({ title, credits }: Pick<Recording, "title" | "credits">) => {
    const where = simple(`${title} ${credits}`);
    return words.every((word) => where.includes(word));
  };
}
