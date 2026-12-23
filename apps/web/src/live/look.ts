import type { Status } from "../audio/protocol";
import type { Section, Song } from "../song/demo";

/** Lo que muestra la pantalla en un momento dado. */
export interface View {
  /**
   * `waiting` es parada al principio de una parte; `paused`, en el medio. `padOnly` es que algo salió
   * mal: se fue la banda, quedó el pad y hay que elegir por dónde volver.
   */
  mode: "waiting" | "paused" | "countIn" | "playing" | "padOnly";
  /** Se está apagando para terminar. */
  ending: boolean;
  /** La banda está baja y sigue el click. */
  lowered: boolean;
  section: number;
  /** Compás dentro de la sección y golpe dentro del compás, contando desde 0. */
  bar: number;
  beat: number;
  /** Renglón de la letra por el que va, o -1 si todavía no empezó ninguno. */
  line: number;
  /** Cuánto falta para entrar, en golpes, mientras se cuenta. */
  countdown: number;
  repeating: boolean;
  /** La parte que sigue en el orden de la canción. */
  following: number | null;
  /** La que viene de verdad, contando el salto pedido. */
  next: number | null;
  /** Salto pedido. `soon` es al próximo compás; si no, al terminar la sección. Una pausa no lo olvida. */
  queued: { section: number; soon: boolean; beats: number | null } | null;
  /** Segundos de canción que ya pasaron. */
  seconds: number;
  /** Nota del pad que está sonando, en semitonos desde Do. */
  pad: number | null;
  /** El equipo frenó el sonido, por ejemplo por una llamada. Vuelve con un toque. */
  asleep: boolean;
  /** Pistas que no se pudieron leer, enteras o en parte. */
  unreadable: readonly number[];
}

/** Lo que el motor no sabe y la pantalla sí. */
export interface Intent {
  pad: number | null;
  soon: boolean;
  /** Lo que se apaga es una pausa. Dura tan poco que avisarlo sería un parpadeo. */
  pausing: boolean;
  /** Se pidió «Solo pad» con la música andando. */
  rescued: boolean;
  asleep: boolean;
  unreadable: readonly number[];
}

export const QUIET: Intent = {
  pad: null,
  soon: false,
  pausing: false,
  rescued: false,
  asleep: false,
  unreadable: [],
};

/**
 * El motor cuenta cuadros enteros, y los golpes de muchos tempos caen entre dos. Sin este margen, justo
 * al empezar una parte parecería que todavía es la anterior.
 */
const MARGIN = 0.5;

export function sectionAt(song: Song, position: number): number {
  const index = song.sections.findIndex((section) => position + MARGIN < section.end);
  return index < 0 ? song.sections.length - 1 : index;
}

/** Cuánto se recorrió entre dos cuadros, de 0 a 1. Afuera de ellos no hay nada recorrido. */
export const progress = (from: number, to: number, position: number) =>
  position < from || position >= to ? 0 : (position - from) / (to - from);

export const barFrames = (song: Song) =>
  (song.timeline.sampleRate * 60 * song.beatsPerBar) / song.tempo;

/** `heard` es el cuadro que se está oyendo: la luz y el golpe tienen que coincidir. */
export function look(song: Song, status: Status, heard: number, intent: Intent): View {
  const beatFrames = barFrames(song) / song.beatsPerBar;
  const counting = status.phase === "countIn";
  const moving = status.phase === "playing";
  const stopped = status.phase === "stopped";
  const padOnly = intent.rescued && (stopped || status.ending);
  // Hasta llegar, lo que se muestra es por dónde se entra: en la cuenta, mientras suena lo que se
  // adelanta de una parte, y lo que tarda en oírse un salto.
  const at = Math.max(0, status.entry, heard);
  const index = sectionAt(song, at);
  const section = song.sections[index] as Section;

  const inside = at - section.start + MARGIN;
  // Si la primera parte se adelanta, la canción empieza un poco antes que su primer compás.
  const bar = Math.min(section.bars - 1, Math.max(0, Math.floor(inside / barFrames(song))));
  const line = section.lines.findLastIndex((line) => line.bar <= bar);
  // Antes de llegar los golpes son negativos: el módulo los devuelve a 0, 1, 2, 3.
  const beats = Math.floor((heard + MARGIN - section.start) / beatFrames);
  const inBar = ((beats % song.beatsPerBar) + song.beatsPerBar) % song.beatsPerBar;
  const toEntry = Math.max(1, Math.ceil((at - heard - MARGIN) / beatFrames));
  // Lo que tarda en oírse el primer golpe de la cuenta no es un golpe más, y todavía no hay ninguno.
  const unheard = counting && toEntry > song.beatsPerBar;

  // Durante la cuenta lo pendiente es la entrada misma: el salto pedido espera aparte.
  const pending = moving && !status.pending?.looped ? status.pending : null;
  const target = pending?.target ?? status.queued;
  const lead = pending?.lead ?? null;
  const queued =
    target === null
      ? null
      : {
          section: sectionAt(song, target),
          soon: intent.soon,
          beats:
            lead === null
              ? null
              : Math.max(1, Math.ceil((lead + status.position - heard) / beatFrames)),
        };
  const following = index + 1 < song.sections.length ? index + 1 : null;
  const resting = inside > 1 && at < section.end ? "paused" : "waiting";

  return {
    mode: padOnly ? "padOnly" : moving ? "playing" : counting ? "countIn" : resting,
    ending: status.ending && !intent.pausing,
    lowered: status.lowered,
    section: index,
    bar,
    beat: stopped || unheard ? -1 : inBar,
    line,
    countdown: counting ? Math.min(song.beatsPerBar, toEntry) : 0,
    // Con un salto pedido ya no se va a repetir. Si se cancela, sigue repitiendo.
    repeating: status.looping !== null && !queued,
    following,
    next: queued ? queued.section : following,
    queued,
    seconds: Math.max(
      0,
      Math.floor((at - (song.sections[0]?.start ?? 0)) / song.timeline.sampleRate),
    ),
    pad: intent.pad,
    asleep: intent.asleep,
    unreadable: intent.unreadable,
  };
}
