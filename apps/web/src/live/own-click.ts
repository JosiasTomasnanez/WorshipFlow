/** El click propio: el sonido que trajo quien toca. Es de cada equipo, como el resto del click: no va en las copias. */
import { useEffect, useState } from "react";
import type { Deck } from "../audio/deck";
import { higher, type Strokes, strokeIn } from "../audio/strokes";
import { Shelf } from "../song/store";
import { toInt16, wave } from "../voice/own";

/** A cuántos cuadros por segundo se guarda. */
const RATE = 48_000;
/** Más que esto no es un golpe, y abrirlo entero dejaría sin memoria a un celu. */
const HEAVIEST = 12_000_000;

/** El primero del compás puede ser otro sonido. */
export type StrokeId = "beat" | "first";

export interface OwnStroke {
  id: StrokeId;
  /** Cómo se llamaba el archivo. */
  name: string;
  /** Ya recortado, a `RATE` cuadros por segundo. */
  samples: Int16Array;
}

export type StrokeProblem = "unreadable" | "silent" | "long" | "full";

export class StrokeError extends Error {
  readonly problem: StrokeProblem;

  constructor(problem: StrokeProblem) {
    super(`click propio: ${problem}`);
    this.problem = problem;
  }
}

export const ownStrokes = new Shelf<OwnStroke>("golpes", (strokes) => strokes);

/** Un solo canal: el click sale por donde diga la mezcla. */
function together(sound: AudioBuffer): Float32Array {
  const sides = Array.from({ length: sound.numberOfChannels }, (_, side) =>
    sound.getChannelData(side),
  );
  return Float32Array.from({ length: sound.length }, (_, at) =>
    sides.reduce((sum, side) => sum + (side[at] as number) / sides.length, 0),
  );
}

/** Guarda como click lo que haya en ese archivo, y lo pone en las canciones que estén abiertas. */
export async function keepStroke(id: StrokeId, file: File): Promise<void> {
  if (file.size > HEAVIEST) throw new StrokeError("long");
  const opener = new OfflineAudioContext(1, 1, RATE);
  const sound = await file
    .arrayBuffer()
    .then((bytes) => opener.decodeAudioData(bytes))
    .catch(() => {
      throw new StrokeError("unreadable");
    });
  const stroke = strokeIn(together(sound), RATE);
  if (!stroke) throw new StrokeError("silent");
  await changed(() =>
    ownStrokes.put({ id, name: file.name.replace(/\.\w+$/, ""), samples: toInt16(stroke) }),
  );
}

/** Saca el del primer golpe, o los dos. */
export const dropStroke = (id: StrokeId) =>
  changed(() => (id === "beat" ? ownStrokes.replace([]) : ownStrokes.remove(id)));

async function changed(change: () => Promise<void>) {
  await change().catch(() => {
    throw new StrokeError("full");
  });
  await Promise.all([...decks].map(tell));
}

/** Los dos golpes, a esa frecuencia. `null` si no trajeron ninguno, o si no se pudo leer. */
async function strokesAt(rate: number): Promise<Strokes | null> {
  try {
    const all = await ownStrokes.all();
    const heard = async (stroke: OwnStroke | undefined) => {
      if (!stroke) return null;
      // El navegador los pasa a la frecuencia que haga falta mejor que nosotros.
      const opener = new OfflineAudioContext(1, 1, rate);
      return (await opener.decodeAudioData(wave(stroke.samples, RATE))).getChannelData(0);
    };
    const [beat, first] = await Promise.all(
      (["beat", "first"] as const).map((id) => heard(all.find((one) => one.id === id))),
    );
    return beat ? { beat, first: first ?? higher(beat) } : null;
  } catch {
    return null;
  }
}

/** Las canciones abiertas: la que suena y la que sigue. */
const decks = new Set<Deck>();

const tell = async (deck: Deck) => {
  const strokes = await strokesAt(deck.context.sampleRate);
  if (decks.has(deck)) deck.setStrokes(strokes);
};

/** Lo que se espera al click propio antes de dar por lista una canción, en milisegundos. */
const PATIENCE = 400;

/** Desde ahora esa canción tiene el click propio, y se entera si lo cambian. */
export function equipClick(deck: Deck): Promise<unknown> {
  decks.add(deck);
  // Si el equipo no contesta, se toca igual: el click puede llegar después.
  return Promise.race([tell(deck), new Promise((resolve) => setTimeout(resolve, PATIENCE))]);
}

export const releaseClick = (deck: Deck) => decks.delete(deck);

/** Cómo se llaman los que hay. `null` es que todavía no se sabe. */
export function useOwnStrokes() {
  const [all, setAll] = useState<readonly OwnStroke[] | null>(ownStrokes.known);
  useEffect(() => {
    let gone = false;
    const look = () => {
      const show = (found: readonly OwnStroke[]) => {
        if (!gone) setAll(found);
      };
      ownStrokes.all().then(show, () => show([]));
    };
    look();
    const leave = ownStrokes.watch(look);
    return () => {
      gone = true;
      leave();
    };
  }, []);
  const nameOf = (id: StrokeId) => all?.find((one) => one.id === id)?.name ?? null;
  return all && { beat: nameOf("beat"), first: nameOf("first") };
}
