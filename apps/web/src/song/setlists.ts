/** Los repertorios guardados en este equipo. */
import { remember } from "../ui/memory";
import type { Setlist } from "./setlist";
import { Shelf } from "./store";

/** El orden depende de qué día es hoy: lo da `inOrder` al mostrarlos. */
export const setlists = new Shelf<Setlist>("repertorios", (all) => all);

const KEY = "vivo";

export async function removeSetlist(id: string) {
  await setlists.remove(id);
  remember(`${KEY} ${id}`, null);
}
