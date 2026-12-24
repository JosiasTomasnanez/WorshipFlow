import type { Arrangement } from "../song/arrangement";
import type { Song } from "../song/demo";
import type { Manner } from "../song/manner";
import type { LoadDeck } from "./opened";

/** Guarda cómo quedó armada, y dice si pudo. */
export type SaveArrangement = (arrangement: Arrangement) => boolean | Promise<boolean>;

/** Una canción, con todo lo que hace falta para tocarla. */
export interface Playable {
  /** Con las partes como se grabaron, en el tono y al tempo en que va. */
  song: Song;
  /** En qué tono y a qué tempo va, y cómo es la grabación. Un momento sin canción no los tiene. */
  manner?: Manner | undefined;
  recorded?: Pick<Song, "key" | "tempo"> | undefined;
  /** Cómo la armaron la última vez. */
  saved: Arrangement;
  save: SaveArrangement;
  load: LoadDeck;
  /** Cómo se arregla una pista que no se pudo leer. */
  remedy: string;
  /** Dónde se corrige: el tempo, el tono, la letra. */
  adjust?: string | undefined;
}
