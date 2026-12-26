import type { Arrangements } from "../song/arrangements";
import type { Song } from "../song/demo";
import type { Manner } from "../song/manner";
import type { ChangeOrders } from "../song/orders";
import type { LoadDeck } from "./opened";

/** Guarda un cambio en los órdenes, y dice si pudo. */
export type SaveOrders = (change: ChangeOrders) => boolean | Promise<boolean>;

/** Una canción, con todo lo que hace falta para tocarla. */
export interface Playable {
  /** Con las partes como se grabaron, en el tono y al tempo en que va. */
  song: Song;
  /** En qué tono y a qué tempo va, y cómo es la grabación. Un momento sin canción no los tiene. */
  manner?: Manner | undefined;
  recorded?: Pick<Song, "key" | "tempo"> | undefined;
  /** Los órdenes que le armaron. */
  saved: Arrangements;
  /** En cuál va. Sin esto, como siempre. */
  which?: string | undefined;
  save: SaveOrders;
  load: LoadDeck;
  /** Cómo se arregla una pista que no se pudo leer. */
  remedy: string;
  /** A qué hora empieza siempre, en el código de tiempo. Sin esto, según su lugar en el repertorio. */
  hour?: number | undefined;
  /** Dónde se corrige: el tempo, el tono, la letra. */
  adjust?: string | undefined;
}
