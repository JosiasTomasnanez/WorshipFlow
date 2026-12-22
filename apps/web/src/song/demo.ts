import sheet from "../../../../crates/wf-demo/song.json";
import type { Beat, Timeline } from "../audio/protocol";

/** Tiene que ser la misma que en `crates/wf-demo/src/lib.rs`. */
const SAMPLE_RATE = 44_100;

export type SectionKind =
  "intro" | "verse" | "prechorus" | "chorus" | "bridge" | "interlude" | "ending";

export interface Section {
  name: string;
  kind: SectionKind;
  /** Primer y último cuadro (sin incluirlo). */
  start: number;
  end: number;
  bars: number;
  /** Letra con los acordes entre corchetes. */
  lines: readonly string[];
  /** Acordes de cada compás, para las partes sin letra. */
  chords: readonly string[];
}

export interface Stem {
  id: string;
  name: string;
  kind: string;
}

export interface Song {
  title: string;
  credits: string;
  key: string;
  tempo: number;
  beatsPerBar: number;
  stems: readonly Stem[];
  sections: readonly Section[];
  timeline: Timeline;
}

/** El himno de ejemplo. La versión corta dura un minuto. */
export function demoSong(form: "full" | "short"): Song {
  const beat = (SAMPLE_RATE * 60) / sheet.tempo;
  const bar = beat * sheet.beatsPerBar;
  const names = form === "short" ? sheet.shortForm : sheet.form;
  let start = 0;
  const sections = names.map((name): Section => {
    const found = sheet.sections.find((section) => section.name === name);
    if (!found) throw new Error(`falta la sección ${name}`);
    const from = start;
    start += found.bars.length * bar;
    return {
      name,
      kind: found.kind as SectionKind,
      start: from,
      end: start,
      bars: found.bars.length,
      lines: found.lines,
      chords: found.bars,
    };
  });
  const beats = Array.from(
    { length: start / beat },
    (_, n): Beat => ({ frame: n * beat, downbeat: n % sheet.beatsPerBar === 0 }),
  );
  return {
    title: sheet.title,
    credits: sheet.credits,
    key: sheet.key,
    tempo: sheet.tempo,
    beatsPerBar: sheet.beatsPerBar,
    stems: sheet.stems,
    sections,
    timeline: {
      sampleRate: SAMPLE_RATE,
      // Después del último compás queda uno más para que se apague el sonido.
      length: start + bar,
      beats,
      sections: sections.map((section) => section.start),
    },
  };
}
