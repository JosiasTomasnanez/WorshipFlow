import {
  type Arrangement,
  type Item,
  kindOf,
  LONGEST,
  LONGEST_NAME,
  type Part,
} from "./arrangement";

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
  return typeof item === "number" ? add(draft, item) : draft;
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

// Los cortes

/** Desde el compás elegido empieza otra parte. En el orden van las dos, así nada cambia de lugar. */
export function cut(draft: Draft): Draft {
  const { parts, order, chosen, bar } = draft;
  const whole = partAt(parts, bar);
  const { kind, bar: start } = parts[whole] as Part;
  const repeats = order.filter((part) => part === whole).length;
  if (start === bar || parts.length >= LONGEST || order.length + repeats > LONGEST) return draft;
  const half = { bar, name: halfName(parts, whole), kind, early: 0 };
  return {
    ...draft,
    parts: [...parts.slice(0, whole + 1), half, ...parts.slice(whole + 1)],
    order: order.flatMap((item) =>
      item === whole
        ? [item, item + 1]
        : typeof item === "number" && item > whole
          ? item + 1
          : item,
    ),
    chosen: chosen + order.slice(0, Math.max(0, chosen)).filter((part) => part === whole).length,
  };
}

/** La parte que empieza en el compás elegido se une con la de antes. */
export function join(draft: Draft): Draft {
  const { parts, order, chosen, bar } = draft;
  const second = partAt(parts, bar);
  if (second === 0 || parts[second]?.bar !== bar) return draft;
  const first = second - 1;
  // Si iban juntas quedan como una sola. Si iba una de las dos, ahora va la parte entera.
  const kept = order.flatMap((part, at) => (part === second && order[at - 1] === first ? [] : at));
  return {
    ...draft,
    parts: parts.filter((_, part) => part !== second),
    order: kept.map((at) => {
      const item = order[at] as Item;
      return typeof item === "number" && item >= second ? item - 1 : item;
    }),
    chosen: kept.findLastIndex((at) => at <= chosen),
  };
}

export function rename(draft: Draft, name: string): Draft {
  const short = name.trim().replace(/\s+/g, " ").slice(0, LONGEST_NAME).trim();
  const part = draft.parts[partAt(draft.parts, draft.bar)];
  if (!short || short === part?.name) return draft;
  return change(draft, { name: short, kind: kindOf(short) });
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
