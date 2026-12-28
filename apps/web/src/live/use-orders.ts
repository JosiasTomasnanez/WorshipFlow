import { useState } from "react";
import { type Arrangement, arranged } from "../song/arrangement";
import {
  type Arrangements,
  added,
  arrangementIn,
  calledIn,
  offered,
  rearrange,
  retitled,
  type Target,
  USUAL,
  type Variant,
  variantIn,
  without,
} from "../song/arrangements";
import type { Song } from "../song/demo";
import type { ChangeOrders } from "../song/orders";
import { newId } from "../song/setlist";
import type { Playable } from "./playable";

/** Lo que hay que saber del repertorio para armar un orden que valga solo ahí. */
export interface Occasion {
  id: string;
  name: string;
  /** Los órdenes que se usan en otro lado. Cambiar uno de esos no es solo de esta vez. */
  used: ReadonlySet<string>;
}

interface Options extends Pick<Playable, "saved" | "which" | "save"> {
  /** Con las partes como se grabaron. */
  whole: Song;
  /** Los órdenes quedaron así, y la canción va en ese. */
  onOrders: (all: Arrangements, which: string | undefined) => void | Promise<void>;
  setlist: Occasion | undefined;
  /** Se entró solo para armar ese. Al terminar se vuelve a la pantalla de antes. */
  only: (() => void) | undefined;
}

/** En qué orden va la canción, cuál se está armando, y lo que cambia al terminar. */
export function useOrders({ whole, saved, which, save, onOrders, setlist, only }: Options) {
  const [open, setOpen] = useState<{ which: string | undefined } | null>(only ? { which } : null);
  const [listed, setListed] = useState(false);
  const [unique] = useState(newId);
  const edited = open ? variantIn(saved, open.which) : undefined;
  /** Es solo de este repertorio, y de esta canción en él. */
  const isOwn = (one: Variant | undefined) =>
    setlist !== undefined && one?.setlist === setlist.id && !setlist.used.has(one.id);
  /** El que armen solo para esta vez va en lugar del que ya tenía. */
  const special = saved.others.find(isOwn)?.id ?? unique;
  const chosen = variantIn(saved, which);
  const bars = whole.sections.reduce((sum, section) => sum + section.bars, 0);

  const apply = async (change: ChangeOrders, next: string | undefined) => {
    // Si el equipo no lo puede guardar, ahora vale igual.
    const kept = save(change);
    await onOrders(change(saved), next);
    await kept;
  };
  const close = () => {
    if (only) only();
    else setOpen(null);
  };
  const target = (once: boolean): Target | undefined => {
    if (once && setlist) return { id: special, name: setlist.name, setlist: setlist.id };
    return edited && { id: edited.id, name: edited.name, setlist: edited.setlist };
  };
  const finished = (done: Arrangement, once: boolean) => (all: Arrangements) =>
    rearrange(all, target(once), done, bars);
  /** Cambiarlo cambia lo que se toca en otros lados: conviene preguntar. */
  const common = setlist && !edited?.fresh && !isOwn(edited);

  return {
    /** Tal como va a ir. */
    song: arranged(whole, arrangementIn(saved, which)),
    /** El nombre del que va, si no es el de siempre. */
    called: chosen && calledIn(chosen, setlist?.id),
    /** Los demás que se pueden elegir. */
    others: offered(saved.others, setlist?.id, which),
    arranging: open && {
      saved: arrangementIn(saved, open.which),
      which: open.which,
      name: edited && calledIn(edited, setlist?.id),
      shared: common ? (edited?.name ?? USUAL) : undefined,
      save: (done: Arrangement, once: boolean) => save(finished(done, once)),
      async onDone(done: Arrangement, once: boolean) {
        await onOrders(finished(done, once)(saved), target(once)?.id);
        close();
      },
      async onCancel() {
        // Tenía nombre y nada más.
        if (edited?.fresh) {
          const change: ChangeOrders = (all) => without(all, edited.id);
          if (only) await save(change);
          else await apply(change, which);
        }
        close();
      },
    },
    /** La lista para elegir otro. */
    listed,
    list: setListed,
    arrange: (which: string | undefined) => setOpen({ which }),
    choose: (which: string | undefined) => onOrders(saved, which),
    async add(name: string, once: boolean) {
      const id = newId();
      const target =
        once && setlist ? { id, name: setlist.name, setlist: setlist.id } : { id, name };
      await apply((all) => added(all, target, which), which);
      setOpen({ which: id });
    },
    rename: (id: string, name: string) => apply((all) => retitled(all, id, name), which),
    remove: (id: string) => apply((all) => without(all, id), id === which ? undefined : which),
  };
}
