/** Lo que se ve de cada canción en la lista. */
import { arranged, type Item } from "../song/arrangement";
import { type Arrangements, arrangementIn, USUAL, type Variant } from "../song/arrangements";
import { lasting, type Song } from "../song/demo";
import { mainTempo, pulse } from "../song/grid";
import { AS_RECORDED, type Facts, factsIn, type Manner } from "../song/manner";
import { NO_TEMPO, type Recording, spanOf, startOf, WAVE } from "../song/recording";
import { lessOf, partOf } from "../song/scene";
import { isUnnamed } from "../song/suggest";
import { type Tone, toneOf } from "../song/tone";

/** Una parte, tal como va a sonar. */
export interface Played {
  tone: Tone;
  bars: number;
  wave: readonly number[];
}

/** Una que no termina ocupa siempre lo mismo, y no tiene nada grabado para dibujar. */
const ENDLESS = { tone: "endless", bars: 2, wave: [], seconds: 0 } as const;

/** Uno de los órdenes de una canción. */
export interface Form extends Pick<Variant, "name" | "setlist"> {
  /** El de siempre no tiene. */
  id?: string | undefined;
  parts: readonly Played[];
  seconds: number;
}

/** El tono, el tempo y lo que dura, como la tocan siempre y con las partes en el orden que armaron. */
export interface Glance extends Facts {
  /** Lo mismo, pero como se grabó. */
  recorded: Facts;
  manner: Manner;
  parts: readonly Played[];
  /** Todos los órdenes que tiene, con lo que duran al tempo de la grabación. El de siempre va primero. */
  forms: readonly [Form, ...Form[]];
  /** Lo que conviene mirar antes de tocarla. */
  unready: string | null;
  themes: readonly string[];
}

export function glance(recording: Recording): Glance {
  const { key, tempo, tempoSource, parts, order, wave, manner = AS_RECORDED } = recording;
  const all = parts.map((one, part) => {
    const [from, to] = spanOf(recording, part);
    return {
      tone: toneOf(one),
      bars: to - from,
      wave: wave.slice(from * WAVE, to * WAVE),
      seconds: startOf(recording, to) - startOf(recording, from),
    };
  });
  const { beatsPerBar } = mainTempo(tempo) ?? NO_TEMPO;
  const played = (order: readonly Item[]) => {
    const parts = order.flatMap((item) => {
      const part = partOf(item);
      const one = part === null ? ENDLESS : all[part];
      const less = lessOf(item);
      if (!one || less === 0) return one ?? [];
      // Con el compás que más se repite: es para un dibujo y para saber cuánto dura.
      const share = Math.max(1 / one.bars, 1 - less / (one.bars * beatsPerBar));
      const { bars, wave, seconds } = one;
      return {
        ...one,
        bars: bars * share,
        wave: wave.slice(0, Math.ceil(wave.length * share)),
        seconds: seconds * share,
      };
    });
    return { parts, seconds: parts.reduce((sum, { seconds }) => sum + seconds, 0) };
  };
  const usual = { name: USUAL, ...played(order ?? all.map((_, part) => part)) };
  const others = recording.others ?? [];
  const recorded = {
    key,
    tempo: pulse(mainTempo(tempo) ?? NO_TEMPO),
    seconds: usual.seconds,
  };
  return {
    ...factsIn(recorded, manner),
    ...{ recorded, manner },
    parts: usual.parts,
    themes: recording.themes ?? [],
    forms: [
      usual,
      ...others.map(({ id, name, setlist, order }) => ({ id, name, setlist, ...played(order) })),
    ],
    unready:
      tempoSource === "guess"
        ? "Falta el tempo"
        : parts.some(({ name }) => isUnnamed(name))
          ? "Partes sin nombre"
          : null,
  };
}

/** Los órdenes de una canción ya abierta, con lo que duran al tempo en que va. */
export function formsOf(song: Song, all: Arrangements): Glance["forms"] {
  const form = ({ id, name, setlist }: Omit<Form, "parts" | "seconds">): Form => {
    const one = arranged(song, arrangementIn(all, id));
    const parts = one.sections.map((section) => ({
      tone: toneOf(section),
      wave: section.wave,
      bars: section.endless ? ENDLESS.bars : section.bars,
    }));
    return { id, name, setlist, parts, seconds: lasting(one) };
  };
  return [form({ name: USUAL }), ...all.others.map(form)];
}
