import sheet from "../../../../crates/wf-demo/song.json";
import outline from "../../../../crates/wf-demo/wave.json";
import type { Beat, Timeline } from "../audio/protocol";
import type { Endless } from "./endless";
import type { Scene } from "./scene";
import type { Color } from "./tone";

/** Tienen que ser las mismas que en `crates/wf-demo/src/lib.rs`. */
const SAMPLE_RATE = 44_100;
const OUTLINE_PER_BAR = 16;

export type SectionKind =
  "intro" | "verse" | "prechorus" | "chorus" | "bridge" | "interlude" | "ending" | "endless";

export interface Line {
  /** Con los acordes entre corchetes. */
  text: string;
  /** En qué compás de su parte empieza, contando desde 0. */
  bar: number;
}

export interface Section {
  name: string;
  kind: SectionKind;
  /** El que eligieron. Sin esto, el de lo que es. */
  color?: Color | undefined;
  /** No está grabada: suena esto hasta que alguien pase a otra. */
  endless?: Endless;
  /** Lo que cambia solo mientras suena. */
  scene?: Scene;
  /** Lo que tienen que tener en cuenta los que tocan. */
  hint?: string;
  /** Lo que se anotó quien mira. Está solo en la que se le muestra. */
  note?: string | undefined;
  /** Primer y último cuadro (sin incluirlo). */
  start: number;
  end: number;
  bars: number;
  /** Cuántos golpes antes del compás ya se la oye, si la voz se adelanta. */
  early: number;
  lines: readonly Line[];
  /** Acordes de cada compás, para las partes sin letra. */
  chords: readonly string[];
  /** Qué tan fuerte suena, de 0 a 100, en pedacitos iguales. Es su dibujo. */
  wave: readonly number[];
}

export interface Stem {
  id: string;
  name: string;
  /** Con cuáles va junta en la mezcla. `click` y `guide` orientan a los músicos: no son la banda. */
  kind: string;
}

export interface Song {
  /** Con qué nombre se guarda lo que se arma con ella. */
  id: string;
  title: string;
  credits: string;
  key: string;
  tempo: number;
  beatsPerBar: number;
  /** El 4 de 3/4, o el 8 de 6/8. */
  beatUnit: number;
  stems: readonly Stem[];
  sections: readonly Section[];
  timeline: Timeline;
}

/** Con qué nombre se guarda lo del himno de ejemplo. */
export const HYMN = sheet.title;

/** Cuántos segundos duran las partes grabadas, de la primera a la última. Lo que no termina no se cuenta. */
export const lasting = ({ sections, timeline }: Pick<Song, "sections" | "timeline">): number =>
  sections.reduce((sum, { endless, start, end }) => sum + (endless ? 0 : end - start), 0) /
  timeline.sampleRate;

/** El himno de ejemplo. La versión corta dura un minuto. */
export function demoSong(form: "full" | "short"): Song {
  const beat = (SAMPLE_RATE * 60) / sheet.tempo;
  const bar = beat * sheet.beatsPerBar;
  const names = form === "short" ? sheet.shortForm : sheet.form;
  const find = (name: string) => {
    const found = sheet.sections.find((section) => section.name === name);
    if (!found) throw new Error(`falta la sección ${name}`);
    return found;
  };
  let start = 0;
  const sections = names.map((name, index): Section => {
    const found = find(name);
    // El dibujo es el de la versión larga: la corta usa el de la primera vez que aparece cada parte.
    const before = sheet.form.slice(0, form === "short" ? sheet.form.indexOf(name) : index);
    const skipped = before.reduce((bars, other) => bars + find(other).bars.length, 0);
    const from = start;
    start += found.bars.length * bar;
    return {
      name,
      kind: found.kind as SectionKind,
      start: from,
      end: start,
      bars: found.bars.length,
      early: 0,
      lines: found.lines.map((text, line) => ({
        text,
        bar: Math.floor((line * found.bars.length) / found.lines.length),
      })),
      chords: found.bars,
      wave: outline.slice(
        skipped * OUTLINE_PER_BAR,
        (skipped + found.bars.length) * OUTLINE_PER_BAR,
      ),
    };
  });
  const beats = Array.from(
    { length: start / beat },
    (_, n): Beat => ({ frame: n * beat, downbeat: n % sheet.beatsPerBar === 0 }),
  );
  return {
    id: HYMN,
    title: sheet.title,
    credits: sheet.credits,
    key: sheet.key,
    tempo: sheet.tempo,
    beatsPerBar: sheet.beatsPerBar,
    beatUnit: 4,
    stems: sheet.stems,
    sections,
    timeline: {
      sampleRate: SAMPLE_RATE,
      // Después del último compás queda uno más para que se apague el sonido.
      length: start + bar,
      beats,
      sections: [...sections.map((section) => section.start), start].map((at) => ({
        start: at,
        early: 0,
      })),
      cuts: [{ at: 0, from: 0 }],
      fadeFrom: start + bar,
    },
  };
}
