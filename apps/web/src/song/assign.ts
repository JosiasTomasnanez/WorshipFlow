/**
 * Qué pedazo de la letra va en cada parte. Las partes pueden no tener nombre todavía, y la letra puede venir
 * sin títulos: se busca el reparto que mejor cierra entre el orden, los nombres y cuánto dura cada una.
 */
import { canonicalLabel, isLyricless, sectionFamily } from "@libretracks/sectionVocab";

/** Una parte de la canción. */
export interface Place {
  name: string;
  /** El nombre lo puso la app: dice cuáles son iguales, pero no qué son. */
  unnamed: boolean;
  bars: number;
}

/** Un pedazo de la letra. */
export interface Piece {
  /** Cómo lo titularon. */
  label: string | null;
  /** Cuántos renglones se cantan. Cero es que son solo acordes. */
  lines: number;
}

interface Meaning {
  /** Verso, coro, puente. `null` si no se sabe. */
  family: string | null;
  number: number | null;
  /** Suele ir sin letra: una introducción, un interludio, un final. */
  played: boolean;
}

function meaning(name: string | null): Meaning {
  const found = name ? canonicalLabel(name, "header") : null;
  const family = sectionFamily(found?.kind);
  return {
    family: family === "refrain" ? "chorus" : family,
    number: found?.number ?? null,
    played: isLyricless(found?.kind),
  };
}

/** Lo que cuesta cada cosa rara: gana el reparto que tiene menos. No hay una exacta, se afinaron probando. */
const COST = {
  /** Una parte que se canta queda vacía. Si es corta, menos: puede ser un interludio. */
  empty: 1,
  /** Lo mismo en la primera y en la última, que muchas veces van sin letra. */
  emptyFirst: 0.4,
  emptyLast: 0.6,
  /** No se usa algo que pegaron. Al final cuesta menos: puede tener más estrofas que la grabación. */
  unused: 1.3,
  unusedEnd: 1.1,
  /** O no se usa una de sus repeticiones. */
  unusedAgain: 0.3,
  /** Se vuelve a cantar algo sin que la letra lo diga. Con un coro es lo normal, con un verso no. */
  chorusAgain: 0.35,
  verseAgain: 1.1,
  /** Y si en el texto recién aparece más adelante, además esto. */
  early: 0.3,
  /** Lo que se repite de más suele estar al final: esto cuesta que esté al principio. */
  soon: 0.05,
  /** Está en otro lugar del texto, pero se llama igual. */
  elsewhere: 0.2,
  /** El mismo nombre, con otro número. */
  otherNumber: 0.7,
  /** Lo que no suele ir ahí: letra en un interludio, o la introducción en el medio. */
  odd: 1.5,
  /** Lo de un coro, en una parte que la voz anuncia de otra manera. */
  notThat: 0.7,
  /** Se llaman igual, y no se sabe qué tienen en común. */
  strangers: 0.4,
  /** El doble o la mitad de renglones por compás que en el resto de la canción. */
  crowded: 1,
  /** Hasta esta parte de lo anterior es lo de siempre: cuatro renglones o cinco da lo mismo. */
  loose: 0.35,
} as const;

/** Cuántos pedazos se pueden saltear de una vez. */
const FARTHEST = 5;
/** Con cuántas velocidades de canto se prueba. */
const PACES = 8;

/** Lo que tienen en común todas las partes que se llaman igual: una familia, nada, o no se sabe. */
type Shared = string | null | undefined;

interface Clues {
  /** En qué orden se cantan los pedazos, con las repeticiones. */
  sequence: readonly number[];
  /** Lo que ya eligieron. `null` es sin letra. */
  chosen: ReadonlyMap<number, number | null>;
  /** Las partes las anuncia una voz: si dice otra cosa, es otra parte. */
  announced: boolean;
}

export function assign(
  places: readonly Place[],
  pieces: readonly Piece[],
  { sequence, chosen, announced }: Clues,
): (number | null)[] {
  if (pieces.length === 0 || places.length === 0) return places.map(() => null);
  const labels = pieces.map(({ label }) => meaning(label));
  // Sin título, cada pedazo es solo igual a sí mismo.
  const families = labels.map(({ family }, index) => family ?? `#${index}`);
  const often = pieces.map(
    (_, index) =>
      sequence.indexOf(index) !== sequence.lastIndexOf(index) ||
      ["chorus", "pre_chorus", "bridge", "tag"].includes(families[index] ?? ""),
  );
  const names = places.map(({ name, unnamed }) => meaning(unnamed ? null : name));

  /** Lo que cuesta poner un pedazo en una parte, sin mirar el orden ni cuánto dura. */
  const fits = places.map(({ unnamed }, part) =>
    pieces.map(({ lines }, piece) => {
      const pick = chosen.get(part);
      if (pick !== undefined) return pick === piece ? 0 : Number.POSITIVE_INFINITY;
      const [own, label] = [names[part] as Meaning, labels[piece] as Meaning];
      if (own.family && label.family) {
        if (own.family !== label.family) return Number.POSITIVE_INFINITY;
        const other = own.number !== null && label.number !== null && own.number !== label.number;
        return other ? COST.otherNumber : 0;
      }
      if (own.family) return own.played === (lines === 0) ? 0 : COST.odd;
      if (!unnamed) return COST.odd;
      const edge =
        (label.family === "intro" && part > 0) ||
        (label.family === "end" && part < places.length - 1);
      return edge ? COST.odd : 0;
    }),
  );
  const typical = places.map(({ bars }) => bars).sort((a, b) => a - b)[places.length >> 1] ?? 1;
  const empties = places.map(({ unnamed, bars }, part) => {
    const pick = chosen.get(part);
    if (pick !== undefined) return pick === null ? 0 : Number.POSITIVE_INFINITY;
    if (!unnamed) return names[part]?.played ? 0.1 : COST.empty;
    const last = part === places.length - 1;
    const cost = part === 0 ? COST.emptyFirst : last ? COST.emptyLast : COST.empty;
    return cost * Math.min(1, bars / typical);
  });

  // Lo que la voz anuncia igual es del mismo tipo. Un coro además dice siempre lo mismo.
  const groups = [...new Set(places.map(({ name }) => name))]
    .map((name) => places.flatMap((place, index) => (place.name === name ? [index] : [])))
    .filter(
      ([first = 0, ...rest]) =>
        rest.length > 0 && (places[first]?.unnamed || names[first]?.family === "chorus"),
    )
    .sort((one, other) => other.length - one.length);
  const groupOf = places.map((_, part) => groups.findIndex((group) => group.includes(part)));
  const options: Shared[] = [undefined, null, ...new Set(families)];

  let best = { cost: Number.POSITIVE_INFINITY, found: places.map((): number | null => null) };
  for (const pace of paces(places, pieces)) {
    const crowds = places.map(({ bars }, part) =>
      pieces.map(({ lines }) =>
        lines === 0 || chosen.has(part)
          ? 0
          : COST.crowded * Math.max(0, Math.abs(Math.log2(lines / bars / pace)) - COST.loose),
      ),
    );
    const shared: Shared[] = groups.map(() => undefined);
    const attempt = () => {
      const taken = new Set<Shared>([...shared, ...names.map(({ family }) => family)]);
      const price = places.map(({ unnamed }, part) => {
        const common = shared[groupOf[part] as number];
        return pieces.map((_, piece) => {
          const family = families[piece];
          const fit = (fits[part]?.[piece] ?? 0) + (crowds[part]?.[piece] ?? 0);
          if (common !== undefined) return common === family ? fit : fit + COST.odd;
          const other = announced && unnamed && !chosen.has(part);
          return other && often[piece] && taken.has(family) ? fit + COST.notThat : fit;
        });
      });
      const again = places.map((_, part) =>
        pieces.map((_, piece) => {
          const [own, label] = [names[part] as Meaning, labels[piece] as Meaning];
          if (own.family && own.family === label.family && own.number === label.number) {
            return COST.elsewhere;
          }
          // Sin títulos, lo que la voz anuncia igual es lo que se repite.
          const alike = !label.family && shared[groupOf[part] as number] === families[piece];
          const soon = COST.soon * (1 - part / places.length);
          return soon + (alike || often[piece] ? COST.chorusAgain : COST.verseAgain);
        }),
      );
      const empty = empties.map((cost, part) =>
        shared[groupOf[part] as number] === null ? cost / 2 : cost,
      );
      const { cost, found } = align({ price, again, empty, sequence });
      const strangers = groups.filter((_, index) => shared[index] === undefined);
      const apart = strangers.reduce((sum, group) => sum + group.length - 1, 0);
      return { found, cost: cost + COST.strangers * apart };
    };
    let own = attempt();
    for (const index of groups.keys()) {
      let right = shared[index];
      for (const option of options) {
        shared[index] = option;
        const next = attempt();
        if (next.cost < own.cost) [own, right] = [next, option];
      }
      shared[index] = right;
    }
    if (own.cost < best.cost) best = own;
  }
  return best.found;
}

/** Cuántos renglones por compás se pueden cantar en esta canción. */
function paces(places: readonly Place[], pieces: readonly Piece[]): number[] {
  const sung = pieces.filter(({ lines }) => lines > 0);
  const all = new Set(places.flatMap(({ bars }) => sung.map(({ lines }) => lines / bars)));
  const sorted = [...all].sort((one, other) => one - other);
  if (sorted.length <= PACES) return sorted.length > 0 ? sorted : [1];
  return Array.from(
    { length: PACES },
    (_, index) => sorted[Math.round((index * (sorted.length - 1)) / (PACES - 1))] as number,
  );
}

interface Walk {
  /** Lo que cuesta cada pedazo en cada parte. */
  price: readonly (readonly number[])[];
  /** Lo que se suma si no es el que sigue en el texto. */
  again: readonly (readonly number[])[];
  /** Lo que cuesta dejar vacía cada parte. */
  empty: readonly number[];
  sequence: readonly number[];
}

/** Recorre las partes y la letra a la par, y se queda con el camino que menos cuesta. */
function align({ price, again, empty, sequence }: Walk) {
  const isFirst = sequence.map((piece, at) => sequence.indexOf(piece) === at);
  const skips = isFirst.map((first) => (first ? COST.unused : COST.unusedAgain));
  const size = sequence.length + 1;
  /** Lo menos que cuesta haber llegado hasta ahí de la letra. */
  let reached = Array.from({ length: size }, (_, at) => (at === 0 ? 0 : Number.POSITIVE_INFINITY));
  const trail: { from: Int16Array; piece: Int16Array }[] = [];
  for (const [part, own] of price.entries()) {
    const next = Array<number>(size).fill(Number.POSITIVE_INFINITY);
    const from = new Int16Array(size);
    const piece = new Int16Array(size);
    const take = (to: number, cost: number, start: number, which: number) => {
      if (cost >= (next[to] as number)) return;
      next[to] = cost;
      from[to] = start;
      piece[to] = which;
    };
    for (const [at, before] of reached.entries()) {
      if (before === Number.POSITIVE_INFINITY) continue;
      let skipped = before;
      for (let to = at; to < Math.min(sequence.length, at + FARTHEST); to++) {
        const which = sequence[to] as number;
        take(to + 1, skipped + (own[which] as number), at, which);
        skipped += skips[to] as number;
      }
      for (const [which, cost] of own.entries()) {
        const early = sequence.indexOf(which) >= at ? COST.early : 0;
        take(at, before + cost + (again[part]?.[which] ?? 0) + early, at, which);
      }
      take(at, before + (empty[part] as number), at, -1);
    }
    reached = next;
    trail.push({ from, piece });
  }
  let [cost, at] = [Number.POSITIVE_INFINITY, 0];
  for (const [end, before] of reached.entries()) {
    const left = isFirst.slice(end).map((first) => (first ? COST.unusedEnd : COST.unusedAgain));
    const total = left.reduce<number>((sum, one) => sum + one, before);
    if (total < cost) [cost, at] = [total, end];
  }
  const found: (number | null)[] = [];
  for (const { from, piece } of trail.reverse()) {
    const which = piece[at] as number;
    found.unshift(which < 0 ? null : which);
    at = from[at] as number;
  }
  return { cost, found };
}
