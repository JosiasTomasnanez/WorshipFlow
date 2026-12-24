import type { Beat, Cut, Entry } from "../audio/protocol";
import { recall, remember } from "../ui/memory";
import type { Line, Section, SectionKind, Song } from "./demo";
import { type Endless, endlessPart, isEndless } from "./endless";

/** Una parte de lo grabado. Llega hasta donde empieza la siguiente. */
export interface Part {
  /** Compás en el que empieza, contando desde 0 en toda la grabación. */
  bar: number;
  name: string;
  kind: SectionKind;
  /** Cuántos golpes antes del compás ya se la oye, si la voz se adelanta. */
  early: number;
}

/** Lo que puede ir en el orden: una parte de lo grabado, por su lugar, o una sin final. */
export type Item = number | Endless;

/** Cómo va una canción: por dónde se cortó la grabación y en qué orden se tocan las partes. */
export interface Arrangement {
  parts: readonly Part[];
  /** Qué partes van, una atrás de la otra. La misma puede ir varias veces. */
  order: readonly Item[];
}

/** Más partes que estas no entran en el mapa de un celu chico. */
export const LONGEST = 40;
export const LONGEST_NAME = 24;

const KINDS: readonly [RegExp, SectionKind][] = [
  [/(pre|sub)\W*(coro|chorus|estribillo)/i, "prechorus"],
  [/coro|chorus|estribillo|refr[aá]n/i, "chorus"],
  [/verso|verse|estrofa/i, "verse"],
  [/puente|bridge/i, "bridge"],
  [/\bintro/i, "intro"],
  [/\b(final|fin|salida|outro|ending|tag|coda)\b/i, "ending"],
];

/**
 * El color sale del nombre: de la primera palabra que se conozca, así «Último coro» también es un coro.
 * Si no se conoce ninguna, va como una parte instrumental.
 */
export function kindOf(name: string): SectionKind {
  const found = KINDS.map(([word, kind]) => ({ at: name.search(word), kind })).filter(
    ({ at }) => at >= 0,
  );
  return found.sort((one, other) => one.at - other.at)[0]?.kind ?? "interlude";
}

/** Un compás de lo grabado, con lo que hace falta para reconocerlo. */
export interface Measure {
  start: number;
  end: number;
  chords: string;
  lines: readonly string[];
  wave: readonly number[];
}

export function measures(song: Song): Measure[] {
  const starts = song.timeline.beats.filter((beat) => beat.downbeat).map((beat) => beat.frame);
  const end = song.sections.at(-1)?.end ?? 0;
  return song.sections.flatMap(({ bars, chords, lines, wave }, index) => {
    const before = song.sections.slice(0, index).reduce((sum, section) => sum + section.bars, 0);
    return Array.from({ length: bars }, (_, bar) => ({
      start: starts[before + bar] ?? end,
      end: starts[before + bar + 1] ?? end,
      chords: chords[bar] ?? "",
      lines: lines.filter((line) => line.bar === bar).map((line) => line.text),
      wave: wave.slice((bar * wave.length) / bars, ((bar + 1) * wave.length) / bars),
    }));
  });
}

/** Las partes y el orden con los que vino la canción. */
export function recorded(song: Song): Arrangement {
  let bar = 0;
  const parts = song.sections.map(({ name, kind, early, bars }) => {
    const part = { bar, name, kind, early };
    bar += bars;
    return part;
  });
  return { parts, order: parts.map((_, part) => part) };
}

const same = (one: unknown, other: unknown) => JSON.stringify(one) === JSON.stringify(other);

export const sameArrangement = (one: Arrangement, other: Arrangement) =>
  same(one.order, other.order) && same(one.parts, other.parts);

/** La grabación tal cual, pero separada en otras partes. */
export function recut(song: Song, parts: readonly Part[]): Song {
  if (same(parts, recorded(song).parts)) return song;
  const all = measures(song);
  const sections = parts.map(({ bar, name, kind, early }, index): Section => {
    const own = all.slice(bar, parts[index + 1]?.bar);
    return {
      name,
      kind,
      early,
      start: own[0]?.start ?? 0,
      end: own.at(-1)?.end ?? 0,
      bars: own.length,
      // Un renglón va con la parte donde empieza, aunque el corte lo agarre por la mitad.
      lines: own.flatMap(({ lines }, at) => lines.map((text): Line => ({ text, bar: at }))),
      chords: own.map((measure) => measure.chords),
      wave: own.flatMap((measure) => measure.wave),
    };
  });
  const entries = sections.map(
    (section, index): Entry => ({
      start: section.start,
      early: pickup(song, section, sections[index - 1]),
    }),
  );
  const end = { start: sections.at(-1)?.end ?? 0, early: 0 };
  return { ...song, sections, timeline: { ...song.timeline, sections: [...entries, end] } };
}

/**
 * La canción como se la va a tocar. Los archivos no cambian: `cuts` le dice al lector de dónde sacar
 * cada tramo, y para todo lo demás es una canción como cualquiera.
 */
export function arrange(song: Song, { parts, order }: Arrangement): Song {
  const source = recut(song, parts);
  if (order.length === 0 || same(order, recorded(source).order)) return source;
  const { timeline } = source;
  // Dónde empieza la canción dentro de los archivos.
  const base = timeline.cuts[0]?.from ?? 0;
  const sections: Section[] = [];
  const entries: Entry[] = [];
  const beats: Beat[] = [];
  const cuts: Cut[] = [];
  const fades: { from: number; to: number }[] = [];
  const recordedAt = (place: number) => {
    const item = order[place];
    return typeof item === "number" ? source.sections[item] : undefined;
  };
  // Si la primera parte se adelanta, ese pedacito va antes y se oye sobre la cuenta.
  let at = pickup(source, recordedAt(0));
  let next = Number.NaN;
  let last: Section | undefined;
  for (const [place, item] of order.entries()) {
    const section = recordedAt(place);
    if (!section) {
      const coming = order.slice(place).findIndex((one) => typeof one === "number");
      const stretch = endlessPart(source, item as Endless, {
        at,
        ringing: recordedAt(place - 1) ?? null,
        tempo: last
          ? { section: last, last: true }
          : { section: recordedAt(place + coming) ?? (source.sections[0] as Section), last: false },
        lead: pickup(source, recordedAt(place + 1)),
      });
      sections.push(stretch.section);
      entries.push(stretch.entry);
      beats.push(...stretch.beats);
      cuts.push(stretch.cut);
      if (stretch.fade) fades.push(stretch.fade);
      at = stretch.section.end;
      next = Number.NaN;
      continue;
    }
    last = section;
    // En cuadros enteros: con muchos tempos las marcas caen entre dos, y el error se iría sumando.
    const [start, end] = [Math.round(section.start), Math.round(section.end)];
    const early = sections.length > 0 ? pickup(source, section, sections.at(-1)) : at;
    if (start !== next) cuts.push({ at: at - early, from: base + start - early });
    for (const { frame, downbeat } of timeline.beats) {
      if (frame >= section.start && frame < section.end) {
        beats.push({ frame: at + Math.round(frame) - start, downbeat });
      }
    }
    sections.push({ ...section, start: at, end: at + end - start });
    entries.push({ start: at, early });
    at += end - start;
    next = end;
  }
  const final = sections.at(-1) as Section;
  // Si se termina en la última parte, el final es el que ya tenía. En otra, el golpe que viene después
  // suena y se va apagando en un compás: cortada justo ahí parecería un error.
  const whole = order.at(-1) === source.sections.length - 1;
  const rest = whole ? timeline.length - next : (final.end - final.start) / final.bars;
  const length = Math.round(at + rest);
  return {
    ...source,
    sections,
    timeline: {
      ...timeline,
      length,
      beats,
      sections: [...entries, { start: at, early: 0 }],
      cuts,
      fades,
      fadeFrom: whole ? length - (timeline.length - timeline.fadeFrom) : at,
    },
  };
}

const made = new WeakMap<Song, WeakMap<Arrangement, Song>>();

/**
 * Lo mismo, pero armada una sola vez. Quien la toca la reconoce por ser el mismo objeto: si fuera otro igual,
 * la abriría de nuevo en el medio de la música.
 */
export function arranged(song: Song, arrangement: Arrangement): Song {
  const versions = made.get(song) ?? new WeakMap<Arrangement, Song>();
  made.set(song, versions);
  const version = versions.get(arrangement) ?? arrange(song, arrangement);
  versions.set(arrangement, version);
  return version;
}

/**
 * Cuántos cuadros antes de su compás se oye ya una parte: sobre el final de la de antes o, si es la
 * primera, sobre la cuenta.
 */
function pickup({ timeline }: Song, section?: Section, before?: Section): number {
  if (!section?.early) return 0;
  const { start, early } = section;
  const [first] = timeline.beats.filter((beat) => beat.frame < start).slice(-early);
  const frames = Math.round(start) - Math.round(first?.frame ?? start);
  // Una parte más corta que eso no se llegaría a oír.
  return !before || frames < before.end - before.start ? frames : 0;
}

/** Cuando una parte va varias veces seguidas, cuál es esta y cuántas son. */
export function turn(sections: readonly Section[], index: number): [at: number, of: number] | null {
  if (sections[index]?.endless) return null;
  const name = sections[index]?.name;
  let [first, last] = [index, index];
  while (sections[first - 1]?.name === name) first--;
  while (sections[last + 1]?.name === name) last++;
  return last > first ? [index - first + 1, last - first + 1] : null;
}

const KEY = "arreglo";
const DRAFT = "borrador";

/** Se guarda por canción. Lo que no se entienda, o no sea de esta canción, es como no tener nada. */
function read(key: string, song: Song): Arrangement | null {
  const saved = recall(`${key} ${song.id}`) as Partial<Arrangement> | null;
  return saved && valid(song, saved) ? { parts: saved.parts, order: saved.order } : null;
}

export const savedArrangement = (song: Song): Arrangement => read(KEY, song) ?? recorded(song);

/** Dice si se pudo guardar. */
export function saveArrangement(song: Song, { parts, order }: Arrangement): boolean {
  const own = { parts, order };
  return remember(`${KEY} ${song.id}`, sameArrangement(own, recorded(song)) ? null : own);
}

/** Lo que se estaba armando si la app se cerró en el medio: un celu la cierra sin preguntar. */
export const unfinished = (song: Song): Arrangement | null => read(DRAFT, song);

export function keepUnfinished(song: Song, draft: Arrangement | null) {
  remember(`${DRAFT} ${song.id}`, draft && { parts: draft.parts, order: draft.order });
}

/** Lo que quedó a medio armar de una canción que ya no está. */
export const forgetUnfinished = (id: string) => remember(`${DRAFT} ${id}`, null);

function valid(song: Song, saved: Partial<Arrangement>): saved is Arrangement {
  const { parts, order } = saved;
  const some = (list: unknown): list is readonly unknown[] =>
    Array.isArray(list) && list.length > 0 && list.length <= LONGEST;
  if (!some(parts) || !some(order)) return false;
  const total = song.sections.reduce((sum, section) => sum + section.bars, 0);
  const whole = (value: unknown, below: number) =>
    Number.isInteger(value) && (value as number) >= 0 && (value as number) < below;
  return (
    parts[0]?.bar === 0 &&
    parts.every(
      (part, at) =>
        whole(part?.bar, total) &&
        part.bar > (parts[at - 1]?.bar ?? -1) &&
        typeof part.name === "string" &&
        part.name.length > 0 &&
        part.name.length <= LONGEST_NAME &&
        typeof part.kind === "string" &&
        whole(part.early, song.beatsPerBar + 1),
    ) &&
    order.every((item) => isEndless(item) || whole(item, parts.length))
  );
}
