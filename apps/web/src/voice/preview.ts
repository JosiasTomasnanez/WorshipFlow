/** Hace oír una palabra como se va a oír tocando: con el click y la cuenta. */
import { openAudio } from "../audio/context";
import type { Song } from "../song/demo";
import { RATE } from "./own";
import { speechFor } from "./speech";

/** Un tempo tranquilo, en segundos por golpe. */
const BEAT = 60 / 84;
const BAR = 4;
/** Lo que puede quedar de un nombre cuando entra el número: lo mismo que deja el motor. */
const TAIL = 0.08;

function tick(context: AudioContext, at: number, strong: boolean) {
  const note = new OscillatorNode(context, { type: "triangle", frequency: strong ? 1600 : 1100 });
  const volume = new GainNode(context, { gain: 0 });
  volume.gain.setValueAtTime(strong ? 0.5 : 0.35, at);
  volume.gain.exponentialRampToValueAtTime(0.001, at + 0.05);
  note.connect(volume).connect(context.destination);
  note.start(at);
  note.stop(at + 0.06);
}

/** Dice ese nombre y cuenta. Con un número, cuenta desde el uno hasta ahí. Devuelve cómo callarla. */
export function preview(what: string | number, onEnd: () => void): () => void {
  const beats = typeof what === "number" ? Math.max(BAR, what) : BAR;
  const context = openAudio(RATE * 2);
  const stop = () => {
    if (context.state !== "closed") void context.close();
  };
  const song = { sections: typeof what === "number" ? [] : [{ name: what }], beatsPerBar: beats };
  speechFor(context, song as unknown as Song).then((speech) => {
    if (!speech || context.state === "closed") return onEnd();
    const { words, numbers, ends, names, lead } = speech;
    const start = context.currentTime + 0.25;
    let free = 0;
    let said = 0;
    for (let beat = 0; beat < beats; beat++) {
      const at = start + beat * BEAT;
      tick(context, at, beat === 0);
      const first = beat === 0 ? (names[0] ?? null) : null;
      const word = first ?? (beat < numbers ? beat : null);
      // Ese número ya lo dijo el nombre, o todavía lo está diciendo.
      if (word === null || at < free - TAIL || (first === null && said === beat + 1)) continue;
      const samples = words[word] as Float32Array<ArrayBuffer>;
      const buffer = new AudioBuffer({ length: samples.length, sampleRate: context.sampleRate });
      buffer.copyToChannel(samples, 0);
      const voice = new AudioBufferSourceNode(context, { buffer });
      voice.connect(context.destination);
      voice.start(at - lead / context.sampleRate);
      free = at + (samples.length - lead) / context.sampleRate;
      said = ends[word] ?? 0;
    }
    const last = new ConstantSourceNode(context, { offset: 0 });
    last.connect(context.destination);
    last.onended = () => {
      stop();
      onEnd();
    };
    last.start();
    last.stop(start + beats * BEAT);
  }, onEnd);
  return stop;
}
