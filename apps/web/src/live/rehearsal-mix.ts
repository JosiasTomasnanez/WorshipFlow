/** La mezcla para ensayar: con todo sonando, menos lo que toca uno. No se guarda, y no mueve la del domingo. */
import { STEREO } from "../audio/deck";
import type { Song } from "../song/demo";
import { type Mine, type Share, savedMine } from "../song/rehearsal";
import { type Channel, freshMix, isGuide, isOwn, type Mix, savedMix } from "./mix";

/** Se la sigue oyendo, pero abajo de lo que uno toca. */
const LOW = 0.5;

const HEARD: Record<Share, Partial<Channel>> = {
  none: { muted: true },
  low: { level: LOW },
  all: {},
  alone: { solo: true },
};

/** Las familias que alguien puede tocar en esta canción. La grabación entera no la toca nadie. */
export const playable = ({ groups }: Mix) =>
  groups.filter((one) => !isOwn(one) && !isGuide(one.id) && one.id !== "reference");

/** Cambia lo que toca, o cómo lo quiere oír. Las demás perillas quedan donde estén. */
export function withMine(mix: Mix, before: Mine, after: Mine): Mix {
  const groups = mix.groups.map((group) => {
    const [was, is] = [before, after].map(({ kinds }) => kinds.includes(group.id));
    if (!was && !is) return group;
    const plain = { ...group, level: 1, muted: false, solo: false };
    return is ? { ...plain, ...HEARD[after.share] } : plain;
  });
  return { ...mix, groups };
}

/**
 * Con qué se empieza. La banda, como se grabó: en la mezcla del domingo puede estar callado lo que se toca en
 * vivo, y en casa hace falta. El click, el pad y la voz, como los tenga cada uno. Todo de los dos lados: se
 * ensaya con auriculares.
 */
export function rehearsalMix(song: Song): Mix {
  const kept = savedMix(song);
  const fresh = freshMix(song, kept.voice, 2);
  const groups = fresh.groups.map((group) => {
    const usual = kept.groups.find(({ id }) => id === group.id);
    if (!usual || !(isOwn(group) || isGuide(group.id))) return group;
    return { ...group, level: usual.level, muted: usual.muted, route: STEREO };
  });
  const nobody: Mine = { kinds: [], share: "all" };
  return withMine({ ...fresh, trim: kept.trim, groups }, nobody, savedMine());
}
