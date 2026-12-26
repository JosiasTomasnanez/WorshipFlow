import type { Song } from "../song/demo";
import { recall, remember } from "../ui/memory";

/** Qué hace el pad solo, sin que nadie lo toque. Va en el tono de la canción. */
export interface PadPlan {
  /** Suena por debajo de toda la canción, desde la cuenta. */
  along: boolean;
  /** Al terminar queda sonando, para una oración. */
  after: boolean;
}

export const NO_PAD: PadPlan = { along: false, after: false };

export const PAD_PLAN = "pad";

/** Es de cada canción: a una le queda bien y a otra no. */
export const savePadPlan = (song: Pick<Song, "id">, { along, after }: PadPlan) =>
  remember(`${PAD_PLAN} ${song.id}`, along || after ? { along, after } : null);

export function savedPadPlan(song: Pick<Song, "id">): PadPlan {
  const saved = recall(`${PAD_PLAN} ${song.id}`) as Partial<PadPlan> | null;
  return { along: saved?.along === true, after: saved?.after === true };
}

/** Lo que se guardó de una canción que ya no está. */
export const forgetPadPlan = (id: string) => remember(`${PAD_PLAN} ${id}`, null);
