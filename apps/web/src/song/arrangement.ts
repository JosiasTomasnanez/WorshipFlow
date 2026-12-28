import type { Beat, Cut, Entry } from "../audio/protocol";
import type { Line, Section, SectionKind, Song } from "./demo";
import { type Endless, endlessPart } from "./endless";
import { gainsOf, hintOf, type Item, lessOf, partOf, type Scene, sceneOf } from "./scene";
import type { Color } from "./tone";

export type { Item } from "./scene";

/** Una parte de lo grabado. Llega hasta donde empieza la siguiente. */
export interface Part {
  /** Compás en el que empieza, contando desde 0 en toda la grabación. */
  bar: number;
  name: string;
  kind: SectionKind;
  /** Cuántos golpes antes del compás ya se la oye, si la voz se adelanta. */
  early: number;
  /** De qué color se la ve, si lo eligieron. Para lo demás sigue siendo lo que es. */
  color?: Color | undefined;
}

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

/** En un medley, lo que va entre el nombre de la parte y el de su canción. */
export const OF_SONG = " · ";
export const withoutSong = (name: string) => name.split(OF_SONG)[0] as string;

/**
 * Qué es sale del nombre: de la primera palabra que se conozca, así «Último coro» también es un coro. Y de ahí el
 * color, si no eligieron otro. Si no se conoce ninguna, va como una parte instrumental.
 */
export function kindOf(full: string): SectionKind {
  const name = withoutSong(full);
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
  const parts = song.sections.map(({ name, kind, early, bars, color }) => {
    const part = { bar, name, kind, early, color };
    bar += bars;
    return part;
  });
  return { parts, order: parts.map((_, part) => part) };
}

const same = (one: unknown, other: unknown) => JSON.stringify(one) === JSON.stringify(other);

/** Para una parte después de la que no viene lo mismo que en la grabación. */
const TURNS = { turns: true } as const;

export const sameArrangement = (one: Arrangement, other: Arrangement) =>
  same(one.order, other.order) && same(one.parts, other.parts);

/** La grabación tal cual, pero separada en otras partes. */
export function recut(song: Song, parts: readonly Part[]): Song {
  if (same(parts, recorded(song).parts)) return song;
  const all = measures(song);
  const sections = parts.map(({ bar, name, kind, early, color }, index): Section => {
    const own = all.slice(bar, parts[index + 1]?.bar);
    return {
      name,
      kind,
      color,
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
      ...(index === sections.length - 1 && song.timeline.sections.at(-2)?.turns && TURNS),
    }),
  );
  const end = { start: sections.at(-1)?.end ?? 0, early: 0 };
  return { ...song, sections, timeline: { ...song.timeline, sections: [...entries, end] } };
}

/** Los golpes de una parte. */
const beatsIn = ({ timeline }: Song, { start, end }: Section): readonly Beat[] =>
  timeline.beats.filter(({ frame }) => frame >= start && frame < end);

/** Cuánto dura una parte, y cuántos golpes se le pueden sacar: un compás entero le queda siempre. */
export function lengthOf(
  song: Song,
  section: Section,
  less = 0,
): { bars: number; beats: number; most: number } {
  const own = beatsIn(song, section);
  const second = own.findIndex(({ downbeat }, at) => downbeat && at > 0);
  const most = second < 0 ? 0 : own.length - second;
  const kept = own.length - Math.min(less, most);
  const last = own.slice(0, kept).findLastIndex(({ downbeat }) => downbeat);
  const whole = own[kept]?.downbeat !== false;
  const bars = own.slice(0, kept).filter(({ downbeat }) => downbeat).length;
  return { bars: whole ? bars : bars - 1, beats: whole ? 0 : kept - last, most };
}

/** La misma parte, pero termina tantos golpes antes. */
function shortened(song: Song, section: Section, less: number): Section {
  const { bars, beats, most } = lengthOf(song, section, less);
  if (Math.min(less, most) === 0) return section;
  const own = beatsIn(song, section);
  const end = (own[own.length - Math.min(less, most)] as Beat).frame;
  const all = beats > 0 ? bars + 1 : bars;
  const { start, lines, chords, wave } = section;
  return {
    ...section,
    end,
    bars: all,
    lines: lines.filter(({ bar }) => bar < all),
    chords: chords.slice(0, all),
    wave: wave.slice(0, Math.ceil((wave.length * (end - start)) / (section.end - start))),
  };
}

/** Desde qué cuadro de la parte se oye el cambio, y cuánto tarda en llegar. */
function timing(song: Song, section: Section, { from = 0, over = 0 }: Scene) {
  const starts = beatsIn(song, section).flatMap(({ frame, downbeat }) =>
    downbeat ? Math.round(frame - section.start) : [],
  );
  const bar = Math.min(from, starts.length - 1);
  const late = starts[bar] ?? 0;
  const until = starts[bar + over] ?? Math.round(section.end - section.start);
  return { ...(late > 0 && { late }), ...(over > 0 && until > late && { over: until - late }) };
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
    const section = source.sections[partOf(order[place]) ?? -1];
    return section && shortened(source, section, lessOf(order[place]));
  };
  // Si la primera parte se adelanta, ese pedacito va antes y se oye sobre la cuenta.
  let at = pickup(source, recordedAt(0));
  let next = Number.NaN;
  let last: Section | undefined;
  /** Lo que dura un compás entero de la última que se sumó. */
  let bar = 0;
  /** Cómo se oyen las pistas en la última que se sumó. */
  let gains: readonly number[] | undefined;
  for (const [place, item] of order.entries()) {
    const section = recordedAt(place);
    if (!section) {
      const coming = order.slice(place).findIndex((one) => partOf(one) !== null);
      const stretch = endlessPart(source, item as Endless, {
        at,
        ringing: recordedAt(place - 1) ?? null,
        tempo: last
          ? { section: last, last: true }
          : { section: recordedAt(place + coming) ?? (source.sections[0] as Section), last: false },
        lead: pickup(source, recordedAt(place + 1)),
      });
      sections.push(stretch.section);
      // Al principio todavía suena lo que quedó de la de antes: lo que ahí estaba callado, sigue callado.
      entries.push({ ...stretch.entry, ...(gains && { gains }) });
      beats.push(...stretch.beats);
      cuts.push(stretch.cut);
      if (stretch.fade) fades.push(stretch.fade);
      at = stretch.section.end;
      bar = (at - stretch.section.start) / stretch.section.bars;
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
    const scene = sceneOf(item);
    gains = gainsOf(source.stems, scene);
    const hint = hintOf(item);
    sections.push({
      ...{ ...section, start: at, end: at + end - start },
      ...(scene && { scene }),
      ...(hint && { hint }),
    });
    const part = partOf(item) as number;
    const entire = source.sections[part] as Section;
    bar = (entire.end - entire.start) / entire.bars;
    const usual = part === source.sections.length - 1 ? null : part + 1;
    const turns =
      partOf(order[place + 1]) !== usual || section !== entire || timeline.sections[part]?.turns;
    entries.push({
      ...{ start: at, early },
      ...(turns && TURNS),
      ...(gains && { gains }),
      ...(scene && timing(source, section, scene)),
      ...(scene?.guide && { tell: scene.guide }),
    });
    at += end - start;
    next = end;
  }
  // Si se termina en la última parte, el final es el que ya tenía. En otra, el golpe que viene después
  // suena y se va apagando en un compás: cortada justo ahí parecería un error.
  const whole = last?.end === source.sections.at(-1)?.end && partOf(order.at(-1)) !== null;
  const rest = whole ? timeline.length - next : bar;
  const length = Math.round(at + rest);
  return {
    ...source,
    sections,
    timeline: {
      ...timeline,
      length,
      beats,
      // Lo que queda en el aire después de la última se oye como venía.
      sections: [...entries, { start: at, early: 0, ...(gains && { gains }) }],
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
