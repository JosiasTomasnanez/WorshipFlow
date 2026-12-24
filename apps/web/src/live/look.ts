import type { Status } from "../audio/protocol";
import { lasting, type Section, type Song } from "../song/demo";
import { barAt, beatAt, beatFrames, MARGIN } from "./pulse";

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
  /** Un momento espontáneo: `in` mientras la parte da vueltas, `out` cuando ya se está por salir. */
  free: "in" | "out" | null;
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
  /** Segundos de canción que ya pasaron, sin contar las partes sin final. */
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
  /** Se pidió «Espontáneo», y la banda todavía no volvió. */
  free: boolean;
  asleep: boolean;
  unreadable: readonly number[];
  /** Golpes de la cuenta con la que se está entrando. Con 0, los de un compás. */
  counted: number;
}

/** De dónde sale lo que se muestra. Con esto, otra pantalla puede mostrar lo mismo. */
export interface Source {
  status: Status;
  heard: number;
  intent: Intent;
  /** No avanza: está parada, o el motor todavía no contestó lo último que se le pidió. */
  still: boolean;
  /** Qué instante se estaba oyendo, en segundos del reloj de audio. */
  time: number;
}

export const QUIET: Intent = {
  pad: null,
  soon: false,
  pausing: false,
  rescued: false,
  free: false,
  asleep: false,
  unreadable: [],
  counted: 0,
};

/** Como está una canción que todavía no se abrió: parada en el principio. */
export const STILL: Status = {
  phase: "stopped",
  position: 0,
  entry: 0,
  ready: false,
  pending: null,
  queued: null,
  looping: null,
  ending: false,
  lowered: false,
  dropouts: 0,
  time: 0,
};

export function sectionAt(song: Song, position: number): number {
  const index = song.sections.findIndex((section) => position + MARGIN < section.end);
  return index < 0 ? song.sections.length - 1 : index;
}

/** Cuánto se recorrió entre dos cuadros, de 0 a 1. Afuera de ellos no hay nada recorrido. */
export const progress = (from: number, to: number, position: number) =>
  position < from || position >= to ? 0 : (position - from) / (to - from);

/** `heard` es el cuadro que se está oyendo: la luz y el golpe tienen que coincidir. */
export function look(song: Song, status: Status, heard: number, intent: Intent): View {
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
  const bar = barAt(song, section, at);
  const line = section.lines.findLastIndex((line) => line.bar <= bar);
  const toEntry = Math.max(1, Math.ceil((at - heard - MARGIN) / beatFrames(song, at)));
  // Antes de llegar se cuenta para atrás desde la entrada: es un compás que no está en la canción.
  const ahead = song.beatsPerBar - 1 - ((toEntry - 1) % song.beatsPerBar);
  const inBar = heard + MARGIN < at ? ahead : beatAt(song, heard);
  const counted = intent.counted || song.beatsPerBar;
  // Lo que tarda en oírse el primer golpe de la cuenta no es un golpe más, y todavía no hay ninguno.
  const unheard = counting && toEntry > counted;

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
              : Math.max(1, Math.ceil((lead + status.position - heard) / beatFrames(song, heard))),
        };
  const following = index + 1 < song.sections.length ? index + 1 : null;
  // En una que no termina da lo mismo dónde se paró.
  const resting = inside > 1 && at < section.end && !section.endless ? "paused" : "waiting";
  // Con un salto pedido ya no se va a repetir. Si se cancela, sigue repitiendo.
  const repeating = status.looping !== null && !queued && !section.endless;
  const before = song.sections.slice(0, index);
  const since = section.endless ? 0 : (at - section.start) / song.timeline.sampleRate;

  return {
    mode: padOnly ? "padOnly" : moving ? "playing" : counting ? "countIn" : resting,
    ending: status.ending && !intent.pausing,
    lowered: status.lowered,
    free: intent.free ? (repeating ? "in" : "out") : null,
    section: index,
    bar,
    // Solo con el pad no hay pulso: las luces marcarían uno que nadie oye.
    beat: stopped || unheard || section.endless === "pad" ? -1 : inBar,
    line,
    countdown: counting ? Math.min(counted, toEntry) : 0,
    repeating,
    following,
    next: queued ? queued.section : following,
    queued,
    seconds: Math.max(0, Math.floor(lasting({ ...song, sections: before }) + since)),
    pad: intent.pad,
    asleep: intent.asleep,
    unreadable: intent.unreadable,
  };
}
