import { download } from "../audio/download";
import type { Speech } from "../audio/protocol";
import voiceUrl from "../audio/wasm/voice.pack?url";
import type { Song } from "../song/demo";
import { hintAs } from "../song/hints";
import { spokenAs } from "./names";
import { bound, ownFor, ownWords } from "./own";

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

/** Una voz lista para una salida de audio: `sound` son todas sus palabras, a la frecuencia de esa salida. */
export interface Speaker {
  voice: Voice;
  sound: Float32Array;
}

/**
 * Lo que hace falta decir en una canción, y nada más: esto va entero al hilo de audio. Cada palabra la dice la
 * primera voz que la tenga.
 */
export function speechOf(
  speakers: readonly [Speaker, ...Speaker[]],
  sampleRate: number,
  { sections, beatsPerBar }: Pick<Song, "sections" | "beatsPerBar">,
): Speech {
  const words: Float32Array[] = [];
  const ends: number[] = [];
  const speakerOf = (word: string) =>
    speakers.find(({ voice }) => Object.hasOwn(voice.words, word));
  const has = (word: string) => speakerOf(word) !== undefined;
  const say = (word: string) => {
    ends.push(Number(/ (\d+)$/.exec(word)?.[1] ?? 0));
    const { voice, sound } = speakerOf(word) as Speaker;
    const [from, length] = voice.words[word] as readonly [number, number];
    const scale = sampleRate / voice.rate;
    return words.push(sound.slice(Math.round(from * scale), Math.round((from + length) * scale)));
  };
  for (let n = 1; n <= Math.max(COUNTED, beatsPerBar) && has(String(n)); n++) say(String(n));
  const numbers = words.length;
  const places = new Map<string, number>();
  const placeOf = (word: string | null) => {
    if (word === null) return null;
    if (!places.has(word)) places.set(word, say(word) - 1);
    return places.get(word) as number;
  };
  const names = sections.map(({ name }) => placeOf(ownFor(name, has) ?? spokenAs(name, has)));
  const hints = sections.map(({ hint }) => placeOf(hintAs(hint, has)));
  // Todas empiezan igual de antes: a las grabadas las acomoda lo mismo que a las de la app.
  const [{ voice }] = speakers;
  return {
    words,
    numbers,
    ends,
    lead: Math.round((voice.lead * sampleRate) / voice.rate),
    names,
    hints,
  };
}

/** La voz de la app, para cada salida de audio que se usó. Se abre una sola vez. */
const opened = new Map<number, Promise<Speaker>>();

const heard = async (
  context: BaseAudioContext,
  { voice, sound }: { voice: Voice; sound: ArrayBuffer },
): Promise<Speaker> => ({
  voice,
  sound: (await context.decodeAudioData(sound)).getChannelData(0),
});

/** `null` si no se la pudo traer. La próxima vez se prueba de nuevo. */
async function appVoice(context: BaseAudioContext): Promise<Speaker | null> {
  const { sampleRate } = context;
  let voice = opened.get(sampleRate);
  if (!voice) {
    voice = download(voiceUrl, (response) => response.arrayBuffer()).then((file) =>
      heard(context, unpack(file)),
    );
    opened.set(sampleRate, voice);
  }
  try {
    return await voice;
  } catch {
    opened.delete(sampleRate);
    return null;
  }
}

/** La que grabó el equipo. `null` si no grabaron nada. */
async function ownVoice(context: BaseAudioContext): Promise<Speaker | null> {
  try {
    const words = await ownWords.all();
    return words.length > 0 ? await heard(context, bound(words)) : null;
  } catch {
    return null;
  }
}

/** Lo que va a decir la voz en una canción: lo grabado por el equipo, y lo demás la app. Sin ninguna, se toca igual. */
export async function speechFor(
  context: BaseAudioContext,
  song: Pick<Song, "sections" | "beatsPerBar">,
): Promise<Speech | undefined> {
  const found = await Promise.all([ownVoice(context), appVoice(context)]);
  const [first, ...rest] = found.filter((speaker) => speaker !== null);
  return first && speechOf([first, ...rest], context.sampleRate, song);
}
