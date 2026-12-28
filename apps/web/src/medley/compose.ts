import type { Part } from "../song/arrangement";
import { sameNamed } from "../song/arrangements";
import { type Medley, type Plan, titled } from "../song/medley";
import { drawing, type Outlines, type Recording, reordered, type Track } from "../song/recording";

/** Una pista ya unida. */
export interface Joined {
  file: string;
  outline: Uint8Array;
  /** Un pedazo no se pudo leer. */
  damaged: boolean;
}

interface Ingredients {
  id: string;
  title: string;
  /** De quién es cada canción. */
  credits: readonly string[];
  medley: Medley;
  plan: Plan;
  joined: readonly Joined[];
  /** Cómo estaba, si ya lo habían armado. */
  before?: Recording | undefined;
}

const LONGEST_CREDITS = 120;

/**
 * Cómo se llama a cada parte para seguirla de un armado al otro: por el pedazo de canción que es, que el nombre
 * puede cambiar. Si después lo cortaron de otra manera, por el nombre.
 */
function called(medley: Medley, parts: readonly Part[], before?: Recording) {
  const pieces = ({ songs, pieces }: Medley) =>
    pieces.map(({ song, bar }) => `${songs[song]?.id} ${bar}`);
  const names = (parts: readonly Part[]) => parts.map(({ name }) => name);
  const old = before?.parts ?? [];
  return before?.medley?.pieces.length === old.length
    ? ([pieces(before.medley), pieces(medley)] as const)
    : ([names(old), names(parts)] as const);
}

/** El medley como queda guardado: desde acá es una canción más. */
export function compose(ingredients: Ingredients): { recording: Recording; outlines: Outlines } {
  const { id, title, medley, plan, joined, before } = ingredients;
  const { frames: _, slots, ...counted } = plan;
  const outlines = joined.map(({ outline }) => outline);
  const tracks = slots.map(({ id, name, kind, damaged }, index): Track => {
    const { file, damaged: broken } = joined[index] as Joined;
    return { id, file, name, kind, on: true, damaged: damaged || broken };
  });
  const span = { first: 0, bars: counted.bars, pickup: counted.pickup };
  const credits = [...new Set(ingredients.credits.filter(Boolean))].join(" · ");
  // Va como lo acaban de armar. Los otros órdenes que tenía siguen, con las partes que queden.
  const { others } = reordered(
    { order: null, others: before?.others },
    sameNamed(...called(medley, plan.parts, before)),
    plan.parts.length,
  );
  const recording: Recording = {
    ...counted,
    ...span,
    id,
    added: before?.added ?? Date.now(),
    title: title || titled(medley.songs.map((song) => song.title)),
    credits: before?.credits || credits.slice(0, LONGEST_CREDITS),
    otherKey: null,
    tracks,
    left: [],
    tempoSource: "hand",
    partsSource: "hand",
    wave: drawing(tracks, outlines, counted.tempo, span),
    spoken: [],
    others,
    manner: before?.manner,
    themes: before?.themes,
    hour: before?.hour,
    medley,
  };
  return { recording, outlines };
}
