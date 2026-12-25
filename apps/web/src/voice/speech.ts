import { download } from "../audio/download";
import type { Speech } from "../audio/protocol";
import voiceUrl from "../audio/wasm/voice.pack?url";
import type { Song } from "../song/demo";
import { spokenAs } from "./names";

/** Las palabras que arma `scripts/build-voice.mjs`, una atrás de la otra, y dónde está cada una. */
export interface Voice {
  /** Cuadros por segundo de las medidas de abajo. */
  rate: number;
  /** Cuánto antes del golpe empieza cada palabra. */
  lead: number;
  /** Dónde empieza cada una, y cuánto dura. */
  words: Readonly<Record<string, readonly [number, number]>>;
}

/** El motor cuenta hasta acá aunque la canción vaya de a cuatro: puede tener compases más largos. */
const COUNTED = 6;

/** La lista, y el sonido comprimido que viene después. */
export function unpack(file: ArrayBuffer): { voice: Voice; sound: ArrayBuffer } {
  const start = 8;
  const mark = new TextDecoder().decode(file.slice(0, 4));
  if (mark !== "WFV1") throw new Error("no es la voz");
  const end = start + new DataView(file).getUint32(4, true);
  const voice = JSON.parse(new TextDecoder().decode(file.slice(start, end)));
  return { voice, sound: file.slice(end) };
}

/**
 * Lo que hace falta decir en una canción, y nada más: esto va entero al hilo de audio. `sound` son todas las
 * palabras, a `sampleRate` cuadros por segundo.
 */
export function speechOf(
  voice: Voice,
  sound: Float32Array,
  sampleRate: number,
  { sections, beatsPerBar }: Pick<Song, "sections" | "beatsPerBar">,
): Speech {
  const scale = sampleRate / voice.rate;
  const words: Float32Array[] = [];
  const ends: number[] = [];
  const say = (word: string) => {
    ends.push(Number(/ (\d+)$/.exec(word)?.[1] ?? 0));
    const [from, length] = voice.words[word] as readonly [number, number];
    return words.push(sound.slice(Math.round(from * scale), Math.round((from + length) * scale)));
  };
  const has = (word: string) => Object.hasOwn(voice.words, word);
  for (let n = 1; n <= Math.max(COUNTED, beatsPerBar) && has(String(n)); n++) say(String(n));
  const numbers = words.length;
  const places = new Map<string, number>();
  const names = sections.map(({ name }) => {
    const word = spokenAs(name, has);
    if (word === null) return null;
    if (!places.has(word)) places.set(word, say(word) - 1);
    return places.get(word) as number;
  });
  return { words, numbers, ends, lead: Math.round(voice.lead * scale), names };
}

/** Todas las palabras, listas para una salida de audio. Se abren una sola vez. */
const opened = new Map<number, Promise<{ voice: Voice; sound: Float32Array }>>();

async function open(context: BaseAudioContext) {
  const file = await download(voiceUrl, (response) => response.arrayBuffer());
  const { voice, sound } = unpack(file);
  return { voice, sound: (await context.decodeAudioData(sound)).getChannelData(0) };
}

/** Lo que va a decir la voz en una canción. Si no se la pudo traer, se toca sin ella. */
export async function speechFor(
  context: BaseAudioContext,
  song: Song,
): Promise<Speech | undefined> {
  const { sampleRate } = context;
  let all = opened.get(sampleRate);
  if (!all) {
    all = open(context);
    opened.set(sampleRate, all);
  }
  try {
    const { voice, sound } = await all;
    return speechOf(voice, sound, sampleRate, song);
  } catch {
    // La próxima vez se prueba de nuevo.
    opened.delete(sampleRate);
    return undefined;
  }
}
