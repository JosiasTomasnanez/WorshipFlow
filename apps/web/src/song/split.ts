/** Una canción que vino entera, en un solo archivo, y las cuatro pistas en que la separa la app. */
import type { Variant } from "./arrangements";
import { type LeftOut, type Outlines, type Recording, retracked, type Track } from "./recording";
import { type Item, partOf, sceneOf, withScene } from "./scene";

export type SplitPart = "voice" | "drums" | "bass" | "rest";

/** En qué se la separa, y cómo queda cada una en la mezcla. */
export const SPLIT: readonly { part: SplitPart; name: string; kind: string }[] = [
  { part: "voice", name: "Voz", kind: "voices" },
  { part: "drums", name: "Batería", kind: "drums" },
  { part: "bass", name: "Bajo", kind: "bass" },
  { part: "rest", name: "Lo demás", kind: "other" },
];

const GUIDES = new Set(["click", "guide"]);
/** De qué familia puede ser una pista que es la canción entera: si el nombre dice un instrumento, es ese solo. */
const WHOLE = new Set(["reference", "other"]);

/** La pista que es la canción entera, si no trae ningún instrumento aparte. */
export function wholeOf({ tracks, score, medley, split }: Recording): Track | null {
  if (score || medley || split) return null;
  const [track, another] = tracks.filter(({ kind }) => !GUIDES.has(kind));
  return track && !another && WHOLE.has(track.kind) ? track : null;
}

/** Cómo quedó una de las cuatro. */
export interface Portion {
  file: string;
  outline: Uint8Array;
  peak: number;
}

/** Más bajo que esto no se oye: es una canción sin ese instrumento, y lo que quedó son restos de los otros. */
const SILENCE = 0.005;

/**
 * La misma canción, con las cuatro pistas en el lugar de la que las traía juntas. Entre todas suenan igual que ella,
 * así que lo que le hayan puesto encima queda como estaba.
 */
export function splitUp(
  recording: Recording,
  outlines: Outlines,
  whole: Track,
  portions: readonly Portion[],
): { recording: Recording; outlines: Outlines } {
  const found = SPLIT.flatMap(({ part, name, kind }, index) => {
    const { file, outline, peak } = portions[index] as Portion;
    const { on, damaged } = whole;
    return [
      { track: { id: part, file, name, kind, on, damaged }, outline, silent: peak < SILENCE },
    ];
  });
  const kept = found.filter(({ silent }) => !silent);
  const left = found.flatMap(({ track, silent }): LeftOut[] =>
    silent ? [{ name: track.name, reason: "silent" }] : [],
  );
  const at = recording.tracks.findIndex(({ id }) => id === whole.id);
  const instead = <T>(all: readonly T[], news: readonly T[]) => all.toSpliced(at, 1, ...news);

  /** Lo que cambiaba solo en una parte, ahora se lo hacen las cuatro. */
  const passed = (item: Item): Item => {
    const { [whole.id]: gain, ...others } = sceneOf(item)?.tracks ?? {};
    if (gain === undefined || partOf(item) === null) return item;
    const all = kept.map(({ track }) => [track.id, gain]);
    return withScene(item, { ...sceneOf(item), tracks: { ...others, ...Object.fromEntries(all) } });
  };
  const variant = (one: Variant): Variant => ({ ...one, order: one.order.map(passed) });
  const { order, others } = recording;
  const drawn = instead(
    outlines,
    kept.map(({ outline }) => outline),
  );
  const tracks = instead(
    recording.tracks,
    kept.map(({ track }) => track),
  );
  const song: Recording = {
    ...recording,
    split: true,
    left: [...recording.left, ...left],
    order: order?.map(passed) ?? null,
    others: others?.map(variant),
  };
  return { recording: retracked(song, tracks, drawn), outlines: drawn };
}
