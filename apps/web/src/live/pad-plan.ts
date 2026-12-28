import { PAD_SOUNDS, type PadSound } from "../audio/pad-sounds";
import type { Song } from "../song/demo";
import { recall, remember } from "../ui/memory";

/** Qué hace el pad solo, sin que nadie lo toque, y con qué suena. Va en el tono de la canción. */
export interface PadPlan {
  /** Suena por debajo de toda la canción, desde la cuenta. */
  along: boolean;
  /** Al terminar queda sonando, para una oración. */
  after: boolean;
  /** El que se eligió para esta canción. Sin elegir, va el último que se haya elegido en cualquiera. */
  sound?: PadSound | undefined;
}

export const NO_PAD: PadPlan = { along: false, after: false };

export const PAD_PLAN = "pad";
/** El último que se eligió. */
const LAST = "pad: sonido";

const known = (sound: unknown): PadSound | undefined => PAD_SOUNDS.find((one) => one === sound);

/** Con qué suena en esa canción. */
export const soundOf = ({ sound }: PadPlan): PadSound => sound ?? known(recall(LAST)) ?? "warm";

/** Es de cada canción: a una le queda bien y a otra no. */
export function savePadPlan(song: Pick<Song, "id">, { along, after, sound }: PadPlan) {
  const plan = { along, after, ...(sound && { sound }) };
  remember(`${PAD_PLAN} ${song.id}`, along || after || sound ? plan : null);
  if (sound) remember(LAST, sound);
}

export function savedPadPlan(song: Pick<Song, "id">): PadPlan {
  const saved = recall(`${PAD_PLAN} ${song.id}`) as Partial<PadPlan> | null;
  const sound = known(saved?.sound);
  return {
    ...{ along: saved?.along === true, after: saved?.after === true },
    ...(sound && { sound }),
  };
}

/** Lo que se guardó de una canción que ya no está. */
export const forgetPadPlan = (id: string) => remember(`${PAD_PLAN} ${id}`, null);
