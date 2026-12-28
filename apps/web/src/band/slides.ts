/** La letra para la gente: qué se proyecta en cada momento. */
import type { View } from "../live/look";
import { barAt, beatFrames } from "../live/pulse";
import { plain } from "../song/chords";
import type { Song } from "../song/demo";

/** Lo que se ve junto en la pantalla. */
export interface Slide {
  section: number;
  /** Compás de su parte en el que se empieza a cantar. */
  bar: number;
  lines: readonly string[];
}

/** Lo que sigue a lo que se está viendo: en qué parte es, y cómo empieza. */
export interface Ahead {
  section: number;
  /** Vacío si esa parte no se canta. */
  line: string;
}

/** Con más renglones, en una pared la letra queda chica. */
const MOST_LINES = 4;

/** La letra de toda la canción, de a pocos renglones. Los grupos quedan parejos: seis son tres y tres. */
export function slidesOf({ sections }: Song): Slide[] {
  return sections.flatMap(({ lines }, section) => {
    const sung = lines
      .map(({ text, bar }) => ({ bar, text: plain(text).replace(/\s+/g, " ").trim() }))
      .filter(({ text }) => text);
    const amount = Math.ceil(sung.length / MOST_LINES);
    return Array.from({ length: amount }, (_, index) => {
      const part = (at: number) => Math.ceil((at * sung.length) / amount);
      const some = sung.slice(part(index), part(index + 1));
      return { section, bar: some[0]?.bar ?? 0, lines: some.map(({ text }) => text) };
    });
  });
}

/**
 * Cuál va ahora, o `title` si todavía no se canta. `null` es la pantalla negra: un solo, o un momento sin
 * canción. Cambia medio compás antes de que se cante, para que la gente llegue a leerla.
 */
export function slideNow(
  song: Song,
  slides: readonly Slide[],
  { mode, section, queued, repeating, next }: View,
  position: number,
): number | "title" | null {
  const here = song.sections[section];
  if (!here) return null;
  const beats = song.beatsPerBar / 2;
  const first = (part: number) => slides.findIndex((slide) => slide.section === part);
  const soon = position + beats * beatFrames(song, position);
  if (mode === "playing") {
    const jumping = queued?.soon === true && queued.beats !== null && queued.beats <= beats;
    if (jumping || (soon >= here.end && !here.endless)) {
      const coming = first(repeating ? section : (next ?? -1));
      if (coming >= 0) return coming;
    }
  }
  const own = first(section);
  // Parada en el principio, lo que se ve es cuál viene.
  const opening = section === 0 && mode === "waiting";
  if (own >= 0 && !opening) {
    const at = mode === "playing" ? Math.min(soon, here.end - 1) : Math.max(position, here.start);
    const bar = barAt(song, here, at);
    return Math.max(
      own,
      slides.findLastIndex((slide) => slide.section === section && slide.bar <= bar),
    );
  }
  if (song.sections.every(({ endless }) => endless)) return null;
  const sung = slides[0]?.section ?? 1;
  return opening || section < sung ? "title" : null;
}

/** Para los coristas: lo que viene después de `now`. `null` es que ahí termina la canción. */
export function ahead(
  { sections }: Song,
  slides: readonly Slide[],
  { section, repeating, next }: View,
  now: ReturnType<typeof slideNow>,
): Ahead | null {
  const [opening] = slides;
  if (now === "title" && opening) {
    return { section: opening.section, line: opening.lines[0] ?? "" };
  }
  const shown = typeof now === "number" ? slides[now] : undefined;
  const after = typeof now === "number" ? slides[now + 1] : undefined;
  if (shown && after?.section === shown.section) {
    return { section: after.section, line: after.lines[0] ?? "" };
  }
  // Si ya se ve la que está por empezar, lo que sigue es lo que va después de esa.
  const early = shown !== undefined && shown.section !== section;
  const coming = early ? shown.section + 1 : repeating ? section : next;
  if (coming === null || !sections[coming]) return null;
  return {
    section: coming,
    line: slides.find((slide) => slide.section === coming)?.lines[0] ?? "",
  };
}
