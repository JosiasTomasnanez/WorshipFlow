import {
  type Arrangement,
  type Item,
  kindOf,
  LONGEST,
  LONGEST_NAME,
  type Part,
} from "./arrangement";
import {
  hintOf,
  inPieces,
  lessOf,
  partOf,
  type Scene,
  sceneOf,
  withHint,
  withLess,
  withPart,
  withScene,
} from "./scene";
import { type Color, painted } from "./tone";

/**
 * Lo que se está armando. Cada cambio devuelve uno nuevo, o el mismo si no se puede hacer: con eso
 * alcanza para apagar un botón y para deshacer.
 */
export interface Draft extends Arrangement {
  /** Cuál del orden está elegida, y qué compás de lo grabado. */
  chosen: number;
  bar: number;
}

/** En qué parte de lo grabado cae un compás. */
export const partAt = (parts: readonly Part[], bar: number) =>
  Math.max(
    0,
    parts.findLastIndex((part) => part.bar <= bar),
  );

// El orden

/** Suma una parte atrás de la elegida, y la elegida pasa a ser esa: así se arma tocando en orden. */
export function add(draft: Draft, item: Item): Draft {
  const { order, chosen } = draft;
  if (order.length >= LONGEST) return draft;
  const at = Math.min(chosen + 1, order.length);
  return { ...draft, order: [...order.slice(0, at), item, ...order.slice(at)], chosen: at };
}

/** Una sin final no necesita ir otra vez. */
export function again(draft: Draft): Draft {
  const item = draft.order[draft.chosen];
  return item !== undefined && partOf(item) !== null ? add(draft, item) : draft;
}

/** Queda elegida la que ocupa su lugar, para poder sacar varias seguidas. */
export function drop(draft: Draft): Draft {
  const { order, chosen } = draft;
  if (order[chosen] === undefined) return draft;
  const left = order.filter((_, at) => at !== chosen);
  return { ...draft, order: left, chosen: Math.min(chosen, left.length - 1) };
}

export function move(draft: Draft, by: 1 | -1): Draft {
  const { order, chosen } = draft;
  const [here, there] = [order[chosen], order[chosen + by]];
  if (here === undefined || there === undefined) return draft;
  const moved = order.map((item, at) => (at === chosen ? there : at === chosen + by ? here : item));
  return { ...draft, order: moved, chosen: chosen + by };
}

// Lo que cambia solo en cada parte

/** La parte elegida suena así. Con todo como en la mezcla vuelve a ser una común. */
export function stage(draft: Draft, scene: Scene): Draft {
  const { order, chosen } = draft;
  return {
    ...draft,
    order: order.map((item, at) => (at === chosen ? withScene(item, scene) : item)),
  };
}

/** Las que son de lo mismo que la elegida, sin contarla: los demás coros, si es un coro. */
export function alike({ parts, order, chosen }: Draft): readonly number[] {
  const like = (item: Item | undefined) => {
    const part = parts[partOf(item) ?? -1];
    // De las que la app no reconoce, solo las que se llaman igual.
    return part && (part.kind === "interlude" ? part.name : part.kind);
  };
  const own = like(order[chosen]);
  if (own === undefined) return [];
  return order.flatMap((item, at) => (at !== chosen && like(item) === own ? at : []));
}

/** Todas las que son de lo mismo suenan como la elegida. */
export function stageAlike(draft: Draft): Draft {
  const { order, chosen } = draft;
  const scene = sceneOf(order[chosen]) ?? {};
  const others = new Set(alike(draft));
  return {
    ...draft,
    order: order.map((item, at) => (others.has(at) ? withScene(item, scene) : item)),
  };
}

/** La parte elegida termina tantos golpes antes de lo que está grabada. */
export function shorten(draft: Draft, less: number): Draft {
  const { order, chosen } = draft;
  return {
    ...draft,
    order: order.map((item, at) => (at === chosen ? withLess(item, less) : item)),
  };
}

/** Lo que tienen que tener en cuenta los que tocan cuando llega la parte elegida. */
export function hinted(draft: Draft, hint: string): Draft {
  const { order, chosen } = draft;
  return {
    ...draft,
    order: order.map((item, at) => (at === chosen ? withHint(item, hint) : item)),
  };
}

// Los cortes

/** Desde el compás elegido empieza otra parte. En el orden van las dos, así nada cambia de lugar. */
export function cut(draft: Draft): Draft {
  const { parts, order, chosen, bar } = draft;
  const whole = partAt(parts, bar);
  const { kind, color, bar: start } = parts[whole] as Part;
  const repeats = order.filter((item) => partOf(item) === whole).length;
  if (start === bar || parts.length >= LONGEST || order.length + repeats > LONGEST) return draft;
  const half = { bar, name: halfName(parts, whole), kind, early: 0, color };
  return {
    ...draft,
    parts: [...parts.slice(0, whole + 1), half, ...parts.slice(whole + 1)],
    order: order.flatMap((item): readonly Item[] => {
      const part = partOf(item) ?? -1;
      if (part < whole) return [item];
      return part === whole ? inPieces(item, [part, part + 1]) : [withPart(item, part + 1)];
    }),
    chosen:
      chosen + order.slice(0, Math.max(0, chosen)).filter((item) => partOf(item) === whole).length,
  };
}

/** La parte que empieza en el compás elegido se une con la de antes. */
export function join(draft: Draft): Draft {
  const { parts, order, chosen, bar } = draft;
  const second = partAt(parts, bar);
  if (second === 0 || parts[second]?.bar !== bar) return draft;
  const first = second - 1;
  // Si iban juntas quedan como una sola. Si iba una de las dos, ahora va la parte entera.
  const kept = order.flatMap((item, at) =>
    partOf(item) === second && partOf(order[at - 1]) === first ? [] : at,
  );
  return {
    ...draft,
    parts: parts.filter((_, part) => part !== second),
    order: kept.map((at) => {
      const item = order[at] as Item;
      const part = partOf(item) ?? -1;
      // Lo que la segunda terminaba antes, ahora lo termina la que quedó.
      const joined = part === first && partOf(order[at + 1]) === second;
      if (joined) {
        const hint = hintOf(item) ?? hintOf(order[at + 1]) ?? "";
        return withHint(withLess(item, lessOf(order[at + 1])), hint);
      }
      return part >= second ? withPart(item, part - 1) : item;
    }),
    chosen: kept.findLastIndex((at) => at <= chosen),
  };
}

/** Sin decir de qué color, va del suyo. */
export function rename(draft: Draft, name: string, color?: Color): Draft {
  const short = name.trim().replace(/\s+/g, " ").slice(0, LONGEST_NAME).trim();
  const part = draft.parts[partAt(draft.parts, draft.bar)];
  if (!short || (short === part?.name && color === part.color)) return draft;
  const { parts, ...rest } = change(draft, { name: short, kind: kindOf(short) });
  return { ...rest, parts: painted(parts, short, color) };
}

/** Un golpe más de adelanto, hasta un compás entero, y vuelta a ninguno. */
export function earlier(draft: Draft, beatsPerBar: number): Draft {
  const at = partAt(draft.parts, draft.bar);
  const { early } = draft.parts[at] as Part;
  // Antes de la primera no hay nada grabado.
  return at === 0 ? draft : change(draft, { early: (early + 1) % (beatsPerBar + 1) });
}

function change(draft: Draft, news: Partial<Part>): Draft {
  const at = partAt(draft.parts, draft.bar);
  const parts = draft.parts.map((part, index) => (index === at ? { ...part, ...news } : part));
  return { ...draft, parts };
}

/** "Coro" cortado en dos da "Coro" y "Coro B". Si se lo vuelve a cortar, "Coro C". */
function halfName(parts: readonly Part[], index: number): string {
  // Se recorta acá, y no al final: si no, en un nombre largo se perdería justo la letra.
  const base = (name = "") =>
    name
      .replace(/ [B-Z]$/, "")
      .slice(0, LONGEST_NAME - 2)
      .trimEnd();
  const own = base(parts[index]?.name);
  let [first, last] = [index, index];
  while (first > 0 && base(parts[first - 1]?.name) === own) first--;
  while (last < parts.length - 1 && base(parts[last + 1]?.name) === own) last++;
  const taken = new Set(parts.slice(first, last + 1).map((part) => part.name));
  const letters = Array.from("BCDEFGHIJKLMNOPQRSTUVWXYZ", (letter) => `${own} ${letter}`);
  return letters.find((name) => !taken.has(name)) ?? own;
}
