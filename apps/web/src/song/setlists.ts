/** Los repertorios guardados en este equipo. */
import { recall, remember } from "../ui/memory";
import type { Setlist } from "./setlist";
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

/** Si ya llegaron a la última, la próxima vez es desde el principio. */
export function keepPlace({ id, entries }: Listed, at: number, now: number) {
  const entry = at > 0 && at < entries.length - 1 ? entries[at] : undefined;
  remember(`${KEY} ${id}`, entry ? { entry: entry.id, time: now } : null);
}

export async function removeSetlist(id: string) {
  await setlists.remove(id);
  remember(`${KEY} ${id}`, null);
}
