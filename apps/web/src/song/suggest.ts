import { kindOf, LONGEST, LONGEST_NAME, type Part } from "./arrangement";
import { barAt, bars, type Span, type Tempo } from "./grid";
import type { HeardGuide } from "./heard";
import { type Color, colorsIn } from "./tone";

/** Algo que dice la voz guía, con todas las veces que lo dice. */
export interface Spoken {
  /** Cómo lo llamaron al escucharlo, o `null` si todavía nadie lo escuchó. Vacío: no es una parte. */
  name: string | null;
  /** De qué color va lo que anuncia, si lo eligieron. */
  color?: Color | undefined;
  /** Cada vez, desde y hasta qué segundo se lo oye, con la cuenta que venga atrás. */
  said: readonly { start: number; end: number }[];
}

/** Entre «Coro» y «dos» puede haber casi un golpe y medio de silencio, y es un solo anuncio. */
const CHAIN = 1.5;

/** Junta cada nombre con la cuenta que lo sigue. Lo que vale para reconocerlo es lo primero que dice. */
export function announcements(guide: HeardGuide, tempo: readonly Tempo[]): Spoken[] {
  const groups = new Map<number, { start: number; end: number }[]>();
  let last: { start: number; end: number } | null = null;
  for (const { start, end, group } of guide.phrases) {
    const [beats = []] = bars(tempo, barAt(tempo, start), 1);
    const beat = beats.length > 1 ? (beats[1] as number) - (beats[0] as number) : 0.7;
    if (last && start - last.end < CHAIN * beat) {
      last.end = Math.max(last.end, end);
      continue;
    }
    last = { start, end };
    groups.set(group, [...(groups.get(group) ?? []), last]);
  }
  return [...groups.values()].map((said) => ({ name: null, said }));
}

/** La última palabra puede pasarse un poco del uno de la parte que anuncia. */
const TAIL = 0.5;
/** Pero algo que se dice desde el uno habla del compás que viene. */
const ON_THE_ONE = 0.25;

/** En qué compás empieza lo que se anuncia: el primero después de que la voz termina. */
export function announcedBar(
  tempo: readonly Tempo[],
  { start, end }: { start: number; end: number },
): number {
  const bar = barAt(tempo, end);
  const [beats = []] = bars(tempo, bar, 1);
  const [one = 0, two = one + 1] = beats;
  const beat = two - one;
  return end - one <= TAIL * beat && start < one - ON_THE_ONE * beat ? bar : bar + 1;
}

const LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";

/** El nombre lo puso la app, porque todavía nadie le puso otro. */
export const isUnnamed = (name: string) => /^Parte ([A-Z]|\d+)$/.test(name);

/** Cómo se llama cada cosa que dice la voz. La letra no cambia mientras se les va poniendo nombre a las otras. */
export const calledBy = (spoken: readonly Spoken[]) =>
  spoken.map(({ name }, index) => name ?? `Parte ${LETTERS[index % LETTERS.length]}`);

/** Las partes según lo que va anunciando la voz. */
export function partsByVoice(
  spoken: readonly Spoken[],
  tempo: readonly Tempo[],
  { first, bars: total }: Span,
): Part[] {
  const names = calledBy(spoken);
  const phrases = spoken
    .flatMap(({ said }, which) => said.map((phrase) => ({ ...phrase, called: names[which] })))
    .filter(({ called }) => called)
    .sort((one, other) => one.start - other.start);
  const found = new Map<number, string>();
  for (const { called = "", ...phrase } of phrases) {
    // De lo que se anunció antes de donde empieza la canción, la primera parte es lo último.
    const bar = Math.max(0, announcedBar(tempo, phrase) - first);
    if (bar < total) found.set(bar, called);
  }
  if (!found.has(0)) found.set(0, "Intro");
  const colors = colorsIn(spoken.map(({ color }, which) => ({ name: names[which] ?? "", color })));
  return [...found]
    .sort(([one], [other]) => one - other)
    .slice(0, LONGEST)
    .map(([bar, name]) => partOf(bar, name, colors.get(name)));
}

const partOf = (bar: number, name: string, color?: Color): Part => ({
  bar,
  name: name.slice(0, LONGEST_NAME),
  kind: kindOf(name),
  early: 0,
  color,
});

/** Cuántos compases se comparan a cada lado. */
const AROUND = 4;
/** Entre una parte y la otra hay por lo menos esto. */
const SHORTEST = 4;
/** De ahí para abajo es la misma parte, tocada con más o menos ganas. */
const SMALLEST_CHANGE = 0.07;

/** Sin voz guía: una parte nueva empieza donde entran o salen instrumentos. */
export function partsByEar(levels: readonly (readonly number[])[], total: number): Part[] {
  // De nada a todo, en 30 decibeles: más abajo no se distingue de no tocar.
  const heard = levels.map((stem) => stem.map((level) => Math.max(0, 1 + level / 30)));
  const mean = (stem: readonly number[], from: number, to: number) => {
    const piece = stem.slice(Math.max(0, from), Math.min(total, to));
    return piece.reduce((sum, one) => sum + one, 0) / Math.max(1, piece.length);
  };
  const changes = Array.from({ length: total }, (_, bar) => {
    const sum = heard.reduce(
      (all, stem) => all + Math.abs(mean(stem, bar, bar + AROUND) - mean(stem, bar - AROUND, bar)),
      0,
    );
    // Casi todo está escrito de a cuatro compases.
    const round = bar % 4 === 0 ? 1.25 : bar % 2 === 0 ? 1.1 : 1;
    return bar === 0 ? 0 : (sum / Math.max(1, heard.length)) * round;
  });
  const enough = Math.max(SMALLEST_CHANGE, Math.max(0, ...changes) * 0.3);
  const cuts = [0];
  const byChange = changes
    .map((change, bar) => ({ change, bar }))
    .sort((a, b) => b.change - a.change);
  for (const { change, bar } of byChange) {
    const apart = [...cuts, total].every((cut) => Math.abs(cut - bar) >= SHORTEST);
    // Al lado de un cambio grande también se nota: el corte va donde más se nota, o no va.
    const around = changes.slice(Math.max(0, bar - SHORTEST + 1), bar + SHORTEST);
    const top = change === Math.max(...around);
    if (change >= enough && top && apart && cuts.length < LONGEST) cuts.push(bar);
  }
  return cuts.sort((a, b) => a - b).map((bar, index) => partOf(bar, `Parte ${index + 1}`));
}
