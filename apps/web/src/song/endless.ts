import type { Beat, Cut, Entry } from "../audio/protocol";
import type { Section, Song } from "./demo";

/**
 * Una parte que no está grabada y no termina: el click, el pad o los dos, hasta que alguien pase a otra.
 * Sirve para hablar, orar o tocar libre en el medio de la canción.
 */
export type Endless = "click" | "pad" | "both";

export const ENDLESS: readonly { what: Endless; name: string }[] = [
  { what: "click", name: "Click" },
  { what: "pad", name: "Pad" },
  { what: "both", name: "Click y pad" },
];

/** Qué se oye en cada una. */
export const SOUNDING: Record<Endless, string> = {
  click: "Suena el click",
  pad: "Suena el pad",
  both: "Suenan el click y el pad",
};

export const isEndless = (value: unknown): value is Endless =>
  ENDLESS.some(({ what }) => what === value);

/** Si en esa parte tiene que sonar el pad. */
export const padded = ({ endless }: Pick<Section, "endless">) =>
  endless === "pad" || endless === "both";

/** Compases que dan vueltas. No suena nada grabado, así que da lo mismo cuántos sean. */
const LOOP = 4;
/** Lo más que se espera a que se apague el final de la grabación. */
const LONGEST_TAIL = 4;

interface Place {
  /** Cuadro de la canción armada donde empieza. */
  at: number;
  /** La parte grabada que venía sonando justo antes, si había. */
  ringing: Section | null;
  /** De dónde sale el tempo: el último compás de una parte que ya pasó, o el primero de una que viene. */
  tempo: { section: Section; last: boolean };
  /** Cuadros que se adelanta la que sigue. */
  lead: number;
}

/** Lo que se le suma a la canción armada. */
interface Stretch {
  section: Section;
  entry: Entry;
  beats: Beat[];
  cut: Cut;
  fade: { from: number; to: number } | null;
}

/**
 * Para el motor es una parte como las demás, que da vueltas sobre un silencio. Antes de las vueltas se
 * apaga lo que venía sonando, y después queda lugar para lo que se adelanta de la que sigue: las dos cosas
 * se oyen una sola vez.
 */
export function endlessPart(song: Song, what: Endless, place: Place): Stretch {
  const { at, ringing, lead } = place;
  const { length, beats } = usualBar(song, place.tempo.section, place.tempo.last);
  const { tail, fadeFrom } = ending(song, ringing, length);
  const before = Math.min(LONGEST_TAIL, Math.ceil(tail / length - 0.01));
  // Siempre sobra algo: la unión con la que sigue empieza un poco antes, y se colaría en cada vuelta.
  const after = Math.floor(lead / length + 0.01) + 1;
  const bars = before + LOOP + after;
  const end = at + bars * length;
  const heard = Math.min(tail, before * length);
  // Si el final es más largo que lo que se espera, se apaga en el último compás.
  const from = Math.min(fadeFrom, tail > heard ? heard - length : heard);
  const silent = at + heard;
  return {
    section: {
      name: ENDLESS.find((one) => one.what === what)?.name ?? "",
      kind: "endless",
      endless: what,
      start: at,
      end,
      bars,
      early: 0,
      lines: [],
      chords: [],
      wave: [],
    },
    entry: {
      start: at,
      early: 0,
      again: at + before * length,
      until: at + (before + LOOP) * length,
      hold: true,
      quiet: what === "pad",
      turns: true,
    },
    beats: Array.from({ length: bars }, (_, bar) =>
      beats.map((beat, n) => ({ frame: at + bar * length + beat, downbeat: n === 0 })),
    ).flat(),
    // Antes de que empiecen los archivos hay silencio. Alcanza hasta un compás después, por si es lo último.
    cut: { at: silent, from: silent - end - length },
    fade: from < heard ? { from: at + from, to: silent } : null,
  };
}

/** Cuánto sigue sonando lo grabado después de una parte, y desde dónde se lo apaga. */
function ending({ sections, timeline }: Song, part: Section | null, bar: number) {
  if (!part) return { tail: 0, fadeFrom: 0 };
  // En el medio de la grabación lo que sigue es otra parte: suena el golpe y se va, como un acorde que
  // se deja sonar. El final de verdad se oye entero.
  if (part.end !== sections.at(-1)?.end) return { tail: bar, fadeFrom: 0 };
  const since = (frame: number) => Math.max(0, Math.round(frame) - Math.round(part.end));
  return { tail: since(timeline.length), fadeFrom: since(timeline.fadeFrom) };
}

/** Un compás entero de esa parte, el último o el primero: cuánto dura y dónde caen sus golpes. */
function usualBar(song: Song, { start, end }: Section, last: boolean) {
  const { timeline, beatsPerBar, tempo } = song;
  const inside = timeline.beats.filter(({ frame }) => frame >= start && frame < end);
  const firsts = inside.flatMap(({ downbeat }, at) => (downbeat ? [at] : []));
  const bars = firsts.map((from, n) => {
    const own = inside.slice(from, firsts[n + 1]).map(({ frame }) => frame);
    const until = inside[firsts[n + 1] ?? inside.length]?.frame ?? end;
    const zero = own[0] as number;
    return {
      length: Math.round(until - zero),
      beats: own.map((frame) => Math.round(frame - zero)),
    };
  });
  const whole = bars.filter(({ beats }) => beats.length === beatsPerBar);
  const found = (whole.length > 0 ? whole : bars).at(last ? -1 : 0);
  if (found) return found;
  const beat = Math.round((timeline.sampleRate * 60) / tempo);
  return {
    length: beat * beatsPerBar,
    beats: Array.from({ length: beatsPerBar }, (_, n) => n * beat),
  };
}

/** La misma canción, pero sin quedarse en esas partes: para escuchar de corrido cómo va a ir. */
export function passing(song: Song): Song {
  if (!song.sections.some((section) => section.endless)) return song;
  const sections = song.timeline.sections.map((entry) => ({ ...entry, hold: false }));
  return { ...song, timeline: { ...song.timeline, sections } };
}
