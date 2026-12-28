/**
 * Los avisos por MIDI a otros programas: qué letra va, a uno que proyecta, y qué parte empieza, a uno de luces.
 * Acá está qué se avisa. Cuándo, en `signaler.ts`.
 */
import { type Slide, slideNow, slidesOf } from "../band/slides";
import type { SectionKind, Song } from "../song/demo";
import { recall, remember } from "../ui/memory";
import type { View } from "./look";

export interface Signals {
  /** A cuál de los que hay enchufados, por su nombre. Con `null` no se avisa nada. */
  to: string | null;
  /** De 1 a 16. */
  channel: number;
  /** La diapositiva que va, con su número en la fuerza de la nota. */
  words: boolean;
  slide: number;
  /** Cuando no se canta, la pantalla queda sin letra. */
  blank: number;
  /** Qué canción del repertorio es, también con la fuerza. */
  songs: boolean;
  song: number;
  /** Una nota distinta por cada tipo de parte, desde esta en adelante. */
  parts: boolean;
  first: number;
  /** A cuál se le manda el tempo. Puede ser otro aparato. Con `null`, a ninguno. */
  clock: string | null;
}

/** A todos los que se les manda algo. */
export const toldOf = ({ to, clock }: Signals): string[] => [
  ...new Set([to, clock].filter((name) => name !== null)),
];

/** La nota y la fuerza más altas que hay en MIDI. */
export const HIGHEST = 127;
export const CHANNELS = 16;

/** Con el mapa MIDI de ProPresenter numerado desde 0. Todo se puede cambiar. */
export const USUAL: Signals = {
  ...{ to: null, channel: 1 },
  ...{ words: true, slide: 19, blank: 1 },
  ...{ songs: false, song: 18 },
  ...{ parts: false, first: 60, clock: null },
};

/** En qué orden van las notas de las partes. No se cambia: ya las pueden tener anotadas en el otro programa. */
export const PARTS = {
  intro: "Intro",
  verse: "Verso",
  prechorus: "Precoro",
  chorus: "Coro",
  bridge: "Puente",
  interlude: "Interludio",
  ending: "Final",
  endless: "Sin final",
} satisfies Record<SectionKind, string>;
const ORDER = Object.keys(PARTS) as SectionKind[];

/** La última que puede ser la primera: después tienen que entrar las demás. */
export const LAST_FIRST = HIGHEST - ORDER.length + 1;

export const noteOf = (kind: SectionKind, { first }: Pick<Signals, "first">) =>
  first + ORDER.indexOf(kind);

const KEY = "avisos por midi";

const whole = (value: unknown, least: number, most: number, usual: number) =>
  typeof value === "number" && Number.isInteger(value) && value >= least && value <= most
    ? value
    : usual;
const truth = (value: unknown, usual: boolean) => (typeof value === "boolean" ? value : usual);

/** Lo guardado puede ser de otra versión: lo que no sirve queda como siempre. */
export function readSignals(saved: unknown): Signals {
  const found = (typeof saved === "object" && saved ? saved : {}) as Record<string, unknown>;
  return {
    to: typeof found.to === "string" ? found.to : null,
    channel: whole(found.channel, 1, CHANNELS, USUAL.channel),
    words: truth(found.words, USUAL.words),
    slide: whole(found.slide, 0, HIGHEST, USUAL.slide),
    blank: whole(found.blank, 0, HIGHEST, USUAL.blank),
    songs: truth(found.songs, USUAL.songs),
    song: whole(found.song, 0, HIGHEST, USUAL.song),
    parts: truth(found.parts, USUAL.parts),
    first: whole(found.first, 0, LAST_FIRST, USUAL.first),
    clock: typeof found.clock === "string" ? found.clock : null,
  };
}

/** Se pregunta en cada cuadro de pantalla: leerlo del disco cada vez trabaría un equipo lento. */
let known: Signals | null = null;

export const savedSignals = (): Signals => {
  known ??= readSignals(recall(KEY));
  return known;
};

/** Dice si quedó guardado. Aunque no, vale mientras la app esté abierta. */
export const saveSignals = (signals: Signals): boolean => {
  known = signals;
  return remember(KEY, signals);
};

const NOTE_ON = 0x90;
const NOTE_OFF = 0x80;

/** Apretar y soltar una nota. Con fuerza 0 sería soltarla. */
export const press = (note: number, force: number, channel: number) =>
  [
    [NOTE_ON | (channel - 1), note, force],
    [NOTE_OFF | (channel - 1), note, 0],
  ] as const;

const textOf = ({ lines }: Pick<Slide, "lines">) => lines.join("\n");

/**
 * La letra como tiene que estar en el otro programa: una diapositiva atrás de la otra, y el coro una sola vez.
 * Sale de la canción entera, así que cada una tiene siempre el mismo número, también en un orden más corto.
 */
export const deckOf = (whole: Song): string[] => [...new Set(slidesOf(whole).map(textOf))];

/** Para pegarla en el otro programa: un renglón vacío es otra diapositiva. */
export const deckText = (whole: Song) => deckOf(whole).join("\n\n");

/** Qué hay que tener avisado en un momento dado. */
export interface Cue {
  /** Lugar en el repertorio, desde 1. */
  song: number | null;
  /** Número de diapositiva, desde 1. Con 0 no va ninguna, y con `null` no se la puede nombrar. */
  slide: number | null;
  /**
   * La parte que está sonando: cuál de las del orden, porque el segundo coro se avisa de nuevo. Sin música no hay
   * ninguna: las luces de la intro van cuando empieza, y no al abrir la canción.
   */
  part: { section: number; kind: SectionKind } | null;
}

/** Lo que hace falta de una canción para avisar, ya calculado. */
export interface Sheet {
  song: Song;
  slides: readonly Slide[];
  numbers: readonly (number | null)[];
  place: number | null;
}

export function sheetOf(song: Song, whole: Song, place: number | null): Sheet {
  const deck = deckOf(whole);
  const slides = slidesOf(song);
  const numbers = slides.map((slide) => {
    const same = deck.indexOf(textOf(slide));
    // Si cortaron la parte a mano, la que tiene su primer renglón.
    const [first = ""] = slide.lines;
    const number =
      (same < 0 ? deck.findIndex((text) => text.split("\n").includes(first)) : same) + 1;
    return number > 0 && number <= HIGHEST ? number : null;
  });
  return { song, slides, numbers, place: place !== null && place <= HIGHEST ? place : null };
}

export function cueAt({ song, slides, numbers, place }: Sheet, view: View, heard: number): Cue {
  const slide = slideNow(song, slides, view, heard);
  const here = song.sections[view.section];
  return {
    song: place,
    slide: typeof slide === "number" ? (numbers[slide] ?? null) : 0,
    part: view.mode === "playing" && here ? { section: view.section, kind: here.kind } : null,
  };
}

/** Las notas que llevan de lo que ya se avisó a lo que hay que avisar, en orden: primero la canción. */
export function between(
  told: Cue | null,
  cue: Cue,
  signals: Signals,
): { note: number; force: number }[] {
  const notes: { note: number; force: number }[] = [];
  const other = told?.song !== cue.song;
  if (signals.songs && cue.song !== null && other) {
    notes.push({ note: signals.song, force: cue.song });
  }
  if (signals.words && cue.slide !== null && (other || told?.slide !== cue.slide)) {
    notes.push(
      cue.slide === 0
        ? { note: signals.blank, force: HIGHEST }
        : { note: signals.slide, force: cue.slide },
    );
  }
  const { part } = cue;
  if (signals.parts && part && (other || told?.part?.section !== part.section)) {
    notes.push({ note: noteOf(part.kind, signals), force: HIGHEST });
  }
  return notes;
}
