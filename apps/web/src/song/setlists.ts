/** Los repertorios guardados en este equipo. */
import { recall, remember } from "../ui/memory";
import { forgetOrders } from "./orders";
import type { Recording } from "./recording";
import { MOST, planned, type Setlist } from "./setlist";
import { Shelf } from "./store";

/** El orden depende de qué día es hoy: lo da `inOrder` al mostrarlos. */
export const setlists = new Shelf<Setlist>("repertorios", (all) => all);

const KEY = "vivo";
/** Más tarde que esto es otra reunión, en milisegundos: se empieza por la primera. */
const SAME_DAY = 6 * 3_600_000;

type Listed = Pick<Setlist, "id" | "entries">;

/** Por dónde iban, si la app se cerró en el medio o salieron a corregir algo. */
export function placeIn({ id, entries }: Listed, now: number): number {
  const saved = recall(`${KEY} ${id}`) as { entry?: unknown; time?: unknown } | null;
  if (typeof saved?.time !== "number" || now - saved.time > SAME_DAY) return 0;
  return Math.max(
    0,
    entries.findIndex((entry) => entry.id === saved.entry),
  );
}

/** Con la primera no hay nada que recordar: siempre se empieza por ahí. */
export function keepPlace({ id, entries }: Listed, at: number, now: number) {
  const entry = at > 0 ? entries[at] : undefined;
  remember(`${KEY} ${id}`, entry ? { entry: entry.id, time: now } : null);
}

/** Suma una canción recién cargada al final de un repertorio. */
export async function include(id: string, { id: song, title }: Pick<Recording, "id" | "title">) {
  const setlist = await setlists.find(id);
  if (!setlist || setlist.entries.length >= MOST) return;
  await setlists.put({ ...setlist, entries: [...setlist.entries, planned(song, title)] });
}

/** Suma las que ya estaban en el equipo, salvo las que el repertorio ya tiene. */
export async function includeMissing(id: string, songs: readonly Recording[]) {
  const { entries = [] } = (await setlists.find(id)) ?? {};
  const inside = new Set(entries.flatMap((entry) => ("song" in entry ? [entry.song] : [])));
  for (const song of songs) if (!inside.has(song.id)) await include(id, song);
}

export async function removeSetlist(id: string) {
  await setlists.remove(id);
  remember(`${KEY} ${id}`, null);
  const left = await setlists.all();
  const used = left
    .flatMap(({ entries }) => entries)
    .flatMap((entry) => ("song" in entry && entry.order) || []);
  await forgetOrders(new Set(left.map(({ id }) => id)), new Set(used));
}
