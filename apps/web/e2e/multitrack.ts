/** Una canción inventada, con cada instrumento en su archivo como las que se compran. Se hace en el momento. */
import { zipped } from "../src/load/zip.fixture.ts";

export const RATE = 44_100;
const BPM = 120;
const BEAT = 60 / BPM;
const BAR = 4 * BEAT;

/** Primero va un compás de click solo. Después 4 de introducción, 8 de verso, 8 de coro y 4 de final. */
const COUNT_IN = 1;
const PARTS = [4, 8, 8, 4];
const BARS = PARTS.reduce((sum, bars) => sum + bars, 0);

/** Re, La, Si menor y Sol: el tono es Re. */
const CHORDS = [
  [146.83, 293.66, 369.99, 440],
  [110, 220, 277.18, 329.63],
  [123.47, 246.94, 293.66, 369.99],
  [98, 196, 246.94, 293.66],
];

/** Qué suena a cierta altura: el segundo desde que arrancó cada nota, y en qué compás de la canción va. */
type Voice = (since: number, bar: number, beat: number) => number;

const tone = (hertz: number, since: number) => Math.sin(2 * Math.PI * hertz * since);
const chord = (bar: number) => CHORDS[bar % CHORDS.length] as number[];

/** Un archivo WAV de un solo canal. */
function wav(voice: Voice): Uint8Array {
  const frames = Math.round((COUNT_IN + BARS) * BAR * RATE);
  const file = Buffer.alloc(44 + frames * 2);
  file.write("RIFF", 0);
  file.writeUInt32LE(36 + frames * 2, 4);
  file.write("WAVEfmt ", 8);
  file.writeUInt32LE(16, 16);
  file.writeUInt16LE(1, 20);
  file.writeUInt16LE(1, 22);
  file.writeUInt32LE(RATE, 24);
  file.writeUInt32LE(RATE * 2, 28);
  file.writeUInt16LE(2, 32);
  file.writeUInt16LE(16, 34);
  file.write("data", 36);
  file.writeUInt32LE(frames * 2, 40);
  for (let frame = 0; frame < frames; frame++) {
    const time = frame / RATE;
    const beat = Math.floor(time / BEAT);
    const value = voice(time - beat * BEAT, Math.floor(beat / 4) - COUNT_IN, beat % 4);
    file.writeInt16LE(Math.round(32_000 * Math.max(-1, Math.min(1, value))), 44 + frame * 2);
  }
  return file;
}

const [intro = 0, verse = 0, chorus = 0] = PARTS;
const FILES: Record<string, Voice> = {
  "Click.wav": (since, _, beat) =>
    since < 0.03 ? 0.7 * tone(beat === 0 ? 1600 : 1100, since) * (1 - since / 0.03) : 0,
  "Bajo.wav": (since, bar) =>
    bar >= 0 && bar < intro + verse + chorus
      ? 0.4 * tone(chord(bar)[0] as number, since) * Math.exp(-3 * since)
      : 0,
  "Piano.wav": (since, bar) =>
    bar >= intro
      ? chord(bar)
          .slice(1)
          .reduce((sum, hertz) => sum + 0.14 * tone(hertz, since), 0) * Math.exp(-2 * since)
      : 0,
  "Batería.wav": (since, bar) =>
    bar >= intro + verse && bar < intro + verse + chorus && since < 0.12
      ? 0.6 * (2 * Math.random() - 1) * Math.exp(-40 * since)
      : 0,
};

/** La canción entera en un solo archivo, que a veces viene de más. Suena de punta a punta. */
const ORIGINAL: Voice = (since) => 0.5 * tone(700, since);

/** La voz que anuncia las partes: habla en el último compás de cada una. Acá es una nota, para reconocerla. */
export const GUIDE = 900;
const ENDS = PARTS.map((_, part) => PARTS.slice(0, part + 1).reduce((sum, bars) => sum + bars, -1));
const guide: Voice = (since, bar) =>
  ENDS.includes(bar) && since < 0.35 ? 0.5 * tone(GUIDE, since) : 0;

/** Palabras de verdad, a la misma frecuencia que las pistas. */
export type Words = Readonly<Record<string, Float32Array>>;
/** Lo que dice antes de cada parte. */
export const NAMES = ["Intro", "Verso 1", "Coro", "Final"];
/** Como las guías que vienen con las canciones: el nombre, y atrás la cuenta. */
const speaking =
  (words: Words): Voice =>
  (since, bar, beat) => {
    const which = [-1, ...ENDS].indexOf(bar);
    const say = (word: string, from: number) =>
      beat < from ? 0 : (words[word]?.[Math.round(((beat - from) * BEAT + since) * RATE)] ?? 0);
    if (which < 0 || which >= NAMES.length) return 0;
    return say((NAMES[which] as string).toLowerCase(), 0) + say("3", 2) + say("4", 3);
  };

interface Extra {
  original?: boolean;
  guided?: boolean;
  words?: Words;
}

/** El ZIP, con el nombre que les ponen quienes las venden. */
export async function multitrack({ original = false, guided = false, words }: Extra = {}) {
  const files = {
    ...FILES,
    ...(original && { "Original.wav": ORIGINAL }),
    ...(guided && { "Guia.wav": guide }),
    ...(words && { "Guia.wav": speaking(words) }),
  };
  const items = Object.entries(files).map(([name, voice]) => ({
    name: `Firme/${name}`,
    content: wav(voice),
  }));
  return {
    name: "Firme - Grupo de Prueba - D - 120bpm.zip",
    mimeType: "application/zip",
    buffer: Buffer.from(await zipped(items).arrayBuffer()),
  };
}

/** La misma canción como se la baja de internet: todo junto en un solo archivo, y sin el click. Puede tener voz. */
export function whole(name = "Firme", words?: Words) {
  const { "Click.wav": _, ...band } = FILES;
  const voices = [...Object.values(band), ...(words ? [speaking(words)] : [])];
  return {
    name: `${name}.wav`,
    mimeType: "audio/wav",
    buffer: Buffer.from(
      wav((since, bar, beat) => voices.reduce((sum, voice) => sum + voice(since, bar, beat), 0)),
    ),
  };
}

/** Como se copia de un cancionero: con los acordes arriba en una parte, y entre corchetes en la otra. */
export const LYRICS = `Verso 1
D            A
Primer renglón del verso
Bm           G
Segundo renglón del verso

Coro
[D]Canta fuerte [A]la primera
[Bm]y después [G]la segunda`;
