/** Los órdenes de una canción: el de siempre, y los que armen para tocarla de otra manera. */
import { recall, remember } from "../ui/memory";
import {
  type Arrangement,
  type Item,
  LONGEST,
  LONGEST_NAME,
  type Part,
  recorded,
  sameArrangement,
} from "./arrangement";
import type { Song } from "./demo";
import { isEndless } from "./endless";
import { isStaged, partOf, withPart } from "./scene";

/** Otro orden para la misma canción. */
export interface Variant {
  id: string;
  name: string;
  order: readonly Item[];
  /** El repertorio para el que lo armaron, si es solo de ese. */
  setlist?: string | undefined;
  /** Tiene nombre y nada más: si salen sin armarlo, no queda. */
  fresh?: boolean | undefined;
}

/** Cómo va una canción, contando todos sus órdenes. Los cortes son de la grabación: valen para todos. */
export interface Arrangements extends Arrangement {
  /** Los demás: `order` es el de siempre. Primero va el último que se armó. */
  others: readonly Variant[];
}

/** Cómo se llama el que no tiene nombre. */
export const USUAL = "Siempre";
/** Y el que armaron para un solo repertorio, mirándolo desde ahí. */
export const ONCE = "Solo esta vez";
export const LONGEST_TITLE = 30;

type Listed = Pick<Variant, "name" | "setlist"> & { id?: string | undefined };

/** Cómo se lo nombra, mirándolo desde ese repertorio. */
export const calledIn = (one: Listed | undefined, setlist?: string) =>
  one?.setlist && one.setlist === setlist ? ONCE : (one?.name ?? USUAL);

/** Los que se ofrecen. Los que eran solo de otro repertorio estorbarían: aparecen si justo va en uno de ellos. */
export function offered<T extends Listed>(all: readonly T[], setlist?: string, which?: string) {
  const [named, once] = [all.filter((one) => !one.setlist), all.filter((one) => one.setlist)];
  return [...named, ...once.filter((one) => one.setlist === setlist || one.id === which)];
}

const same = (one: unknown, other: unknown) => JSON.stringify(one) === JSON.stringify(other);

/** El de antes si no cambió nada: con el mismo objeto, no hace falta abrir la canción de nuevo. */
const kept = <T>(now: T, before: T) => (same(now, before) ? before : now);

export const variantIn = ({ others }: Pick<Arrangements, "others">, which?: string) =>
  others.find(({ id }) => id === which);

const known = new WeakMap<readonly Part[], WeakMap<readonly Item[], Arrangement>>();

/** Como va en uno de ellos. Sin decir cuál, o si ya lo borraron, es el de siempre. */
export function arrangementIn(all: Arrangements, which?: string): Arrangement {
  const { parts } = all;
  const order = variantIn(all, which)?.order ?? all.order;
  const made = known.get(parts) ?? new WeakMap<readonly Item[], Arrangement>();
  known.set(parts, made);
  const one = made.get(order) ?? { parts, order };
  made.set(order, one);
  return one;
}

/** De cada parte de antes, cuáles de las de ahora ocupan su lugar. */
export type Pieces = readonly (readonly number[])[];

/** `from` y `to` dicen dónde empieza cada parte, antes y ahora, y dónde termina la última. */
export function piecesOf(from: readonly number[], to: readonly number[]): Pieces {
  const shared = (old: number, now: number) =>
    Math.min(from[old + 1] as number, to[now + 1] as number) -
    Math.max(from[old] as number, to[now] as number);
  const [before, after] = [from.slice(1).map((_, old) => old), to.slice(1).map((_, now) => now)];
  const most = (list: readonly number[], size: (one: number) => number) =>
    list.reduce((best, one) => (size(one) > (best < 0 ? 0 : size(best)) ? one : best), -1);
  const owners = after.map((now) => most(before, (old) => shared(old, now)));
  return before.map((old) => {
    const own = after.filter((now) => owners[now] === old);
    // Si quedó adentro de una más grande, ahora va esa entera.
    const holder = own.length > 0 ? -1 : most(after, (now) => shared(old, now));
    return holder < 0 ? own : [holder];
  });
}

/** Dónde quedó cada parte, por cómo se la llama: el segundo coro sigue siendo el segundo coro. */
export function sameNamed(before: readonly string[], now: readonly string[]): Pieces {
  const nth = (names: readonly string[]) => {
    const times = new Map<string, number>();
    return names.map((name) => {
      const time = times.get(name) ?? 0;
      times.set(name, time + 1);
      return `${name} ${time}`;
    });
  };
  const places = nth(now);
  return nth(before).map((name) => places.flatMap((place, at) => (place === name ? at : [])));
}

/** El mismo orden, dicho con los cortes de ahora. */
export function followed(order: readonly Item[], pieces: Pieces): readonly Item[] {
  if (pieces.every((own, old) => own.length === 1 && own[0] === old)) return order;
  const next = order.flatMap((item, at): readonly Item[] => {
    const part = partOf(item);
    if (part === null) return [item];
    const own = pieces[part] ?? [];
    // Dos que iban una atrás de la otra y ahora son una sola, van una vez.
    const joined = partOf(order[at - 1]) === part - 1 && pieces[part - 1]?.at(-1) === own[0];
    return (joined ? own.slice(1) : own).map((now) => withPart(item, now));
  });
  return next.slice(0, LONGEST);
}

const edges = (parts: readonly Part[], bars: number) => [...parts.map(({ bar }) => bar), bars];
const recut = (before: readonly Part[], now: readonly Part[], bars: number) =>
  piecesOf(edges(before, bars), edges(now, bars));

/** Si cambió qué partes van o cuándo, y no solo por dónde se cortan. */
export const reorders = (before: Arrangement, now: Arrangement, bars: number) =>
  !same(followed(before.order, recut(before.parts, now.parts, bars)), now.order);

/** Cuál se armó. */
export type Target = Pick<Variant, "id" | "name" | "setlist">;

/** Cómo quedan todos después de armar uno, que puede ser nuevo. Sin decir cuál, es el de siempre. */
export function rearrange(
  all: Arrangements,
  target: Target | undefined,
  { parts, order }: Arrangement,
  /** Cuántos compases tiene la grabación. */
  bars: number,
): Arrangements {
  const pieces = recut(all.parts, parts, bars);
  const others = all.others.map(
    (one): Variant =>
      one.id === target?.id
        ? { ...one, order: kept(order, one.order), fresh: undefined }
        : { ...one, order: followed(one.order, pieces) },
  );
  return {
    parts: kept(parts, all.parts),
    order: target ? followed(all.order, pieces) : kept(order, all.order),
    others:
      !target || variantIn(all, target.id)
        ? others
        : [{ ...target, name: freeName(all, target.name), order }, ...others],
  };
}

/** Uno nuevo, que empieza siendo igual a otro. Falta armarlo. */
export const added = (all: Arrangements, target: Target, like?: string): Arrangements => ({
  ...all,
  others: [
    {
      ...{ ...target, name: freeName(all, target.name) },
      ...{ order: arrangementIn(all, like).order, fresh: true },
    },
    ...all.others,
  ],
});

/** Al ponerle nombre deja de ser de un solo repertorio. */
export const retitled = (all: Arrangements, which: string, name: string): Arrangements => ({
  ...all,
  others: all.others.map((one) =>
    one.id === which ? { ...one, name: freeName(all, name, which), setlist: undefined } : one,
  ),
});

export const without = (all: Arrangements, which: string): Arrangements => ({
  ...all,
  others: all.others.filter(({ id }) => id !== which),
});

/** Dos con el mismo nombre no se distinguirían en la lista: al segundo se le suma un número. */
function freeName({ others }: Arrangements, name: string, own?: string): string {
  const taken = [USUAL, ...others.filter(({ id }) => id !== own).map((one) => one.name)];
  const free = (name: string) => !taken.some((other) => other.toLowerCase() === name.toLowerCase());
  const short = name.trim().replace(/\s+/g, " ").slice(0, LONGEST_TITLE).trim() || "Otro";
  if (free(short)) return short;
  const base = short.slice(0, LONGEST_TITLE - 3).trim();
  const names = Array.from({ length: taken.length + 1 }, (_, count) => `${base} ${count + 2}`);
  return names.find(free) ?? base;
}

// Lo que queda guardado. Las canciones cargadas llevan sus órdenes con ellas: esto es para el himno.

const KEY = "arreglo";
const DRAFT = "borrador";

/** Lo que no se entienda, o no sea de esta canción, es como no tener nada. */
export function savedArrangements(song: Song): Arrangements {
  const saved = recall(`${KEY} ${song.id}`) as Partial<Arrangements> | null;
  if (!saved || !valid(song, saved)) return { ...recorded(song), others: [] };
  const { parts, order } = saved;
  const others: readonly (Partial<Variant> | null)[] = Array.isArray(saved.others)
    ? saved.others
    : [];
  const good = (one: Partial<Variant> | null): one is Variant =>
    typeof one?.id === "string" &&
    typeof one.name === "string" &&
    one.name.length > 0 &&
    one.name.length <= LONGEST_TITLE &&
    valid(song, { ...one, parts });
  return { parts, order, others: others.filter(good) };
}

/** Dice si se pudo guardar. */
export function saveArrangements(song: Song, { parts, order, others }: Arrangements): boolean {
  const plain = others.length === 0 && sameArrangement({ parts, order }, recorded(song));
  return remember(`${KEY} ${song.id}`, plain ? null : { parts, order, others });
}

/** Lo que se estaba armando si la app se cerró en el medio: un celu la cierra sin preguntar. */
export function unfinished(song: Song, which?: string): Arrangement | null {
  const saved = recall(`${DRAFT} ${song.id}`) as (Partial<Arrangement> & { which?: string }) | null;
  if (!saved || saved.which !== which || !valid(song, saved)) return null;
  return { parts: saved.parts, order: saved.order };
}

export function keepUnfinished(song: Song, draft: Arrangement | null, which?: string) {
  remember(`${DRAFT} ${song.id}`, draft && { parts: draft.parts, order: draft.order, which });
}

/** Lo que quedó a medio armar de una canción que ya no está. */
export const forgetUnfinished = (id: string) => remember(`${DRAFT} ${id}`, null);

function valid<T extends Partial<Arrangement>>(song: Song, saved: T): saved is T & Arrangement {
  const { parts, order } = saved;
  const some = (list: unknown): list is readonly unknown[] =>
    Array.isArray(list) && list.length > 0 && list.length <= LONGEST;
  if (!some(parts) || !some(order)) return false;
  const total = song.sections.reduce((sum, section) => sum + section.bars, 0);
  const whole = (value: unknown, below: number) =>
    Number.isInteger(value) && (value as number) >= 0 && (value as number) < below;
  return (
    parts[0]?.bar === 0 &&
    parts.every(
      (part, at) =>
        whole(part?.bar, total) &&
        part.bar > (parts[at - 1]?.bar ?? -1) &&
        typeof part.name === "string" &&
        part.name.length > 0 &&
        part.name.length <= LONGEST_NAME &&
        typeof part.kind === "string" &&
        (part.color === undefined || typeof part.color === "string") &&
        whole(part.early, song.beatsPerBar + 1),
    ) &&
    order.every(
      (item) => isEndless(item) || whole(item, parts.length) || isStaged(item, parts.length),
    )
  );
}
