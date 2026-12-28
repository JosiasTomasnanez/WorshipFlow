/** Los órdenes guardados de cualquier canción: las cargadas los llevan con ellas, y el himno los tiene aparte. */
import {
  type Arrangements,
  saveArrangements,
  savedArrangements,
  type Variant,
} from "./arrangements";
import { demoSong, HYMN } from "./demo";
import { library } from "./library";
import { arrangementsOf, rearranged } from "./recording";

/** Un cambio en los órdenes. Se hace sobre lo que esté guardado en ese momento. */
export type ChangeOrders = (now: Arrangements) => Arrangements;

/** Dice si se pudo guardar. */
export async function changeOrders(id: string, change: ChangeOrders): Promise<boolean> {
  if (id === HYMN) {
    const hymn = demoSong("full");
    return saveArrangements(hymn, change(savedArrangements(hymn)));
  }
  try {
    await library.change(id, (now) => rearranged(now, change(arrangementsOf(now))));
    return true;
  } catch {
    return false;
  }
}

/** Los que eran solo de un repertorio que ya no está. Quedan los que se usen en otro. */
export async function forgetOrders(setlists: ReadonlySet<string>, used: ReadonlySet<string>) {
  const gone = ({ setlist, id }: Variant) =>
    setlist !== undefined && !setlists.has(setlist) && !used.has(id);
  const songs = (await library.all()).filter(({ others }) => others?.some(gone));
  for (const id of [HYMN, ...songs.map(({ id }) => id)]) {
    await changeOrders(id, (all) => ({ ...all, others: all.others.filter((one) => !gone(one)) }));
  }
}
