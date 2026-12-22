import type { Status } from "../audio/protocol";
import type { Song } from "../song/demo";

/** Lo que muestra la pantalla en un momento dado. */
export interface View {
  mode: "waiting" | "countIn" | "playing" | "padOnly";
  /** Se está apagando para terminar. */
  ending: boolean;
  section: number;
  /** Compás dentro de la sección y golpe dentro del compás, contando desde 0. */
  bar: number;
  beat: number;
  /** Renglón de la letra por el que va. */
  line: number;
  /** Cuánto falta para entrar, en golpes, mientras se cuenta. */
  countdown: number;
  repeating: boolean;
  /** La sección que viene, contando el salto pedido. Si se está repitiendo, la que sigue al soltar. */
  next: number | null;
  /** Salto pedido. `soon` es al próximo compás; si no, al terminar la sección. */
  queued: { section: number; soon: boolean; beats: number | null } | null;
}

/** Lo que el motor no sabe y la pantalla sí. */
export interface Intent {
  padOnly: boolean;
  /** Sección a la que se está entrando. */
  entry: number;
  soon: boolean;
}

export function sectionAt(song: Song, position: number): number {
  const index = song.sections.findIndex((section) => position < section.end);
  return index < 0 ? song.sections.length - 1 : index;
}

/** `heard` es el cuadro que se está oyendo: la luz y el golpe tienen que coincidir. */
export function look(song: Song, status: Status, heard: number, intent: Intent): View {
  const beatFrames = (song.timeline.sampleRate * 60) / song.tempo;
  const counting = status.phase === "countIn";
  const moving = status.phase === "playing";
  const stopped = status.phase === "stopped";
  const padOnly = intent.padOnly && (stopped || status.ending);
  const at = Math.max(0, heard);
  const index = counting ? intent.entry : sectionAt(song, at);
  const section = song.sections[index] as Song["sections"][number];

  // En la cuenta los golpes son negativos: el módulo los devuelve a 0, 1, 2, 3.
  const beats = Math.floor((heard - section.start) / beatFrames);
  const inBar = ((beats % song.beatsPerBar) + song.beatsPerBar) % song.beatsPerBar;
  const bar = Math.min(section.bars - 1, Math.max(0, Math.floor(beats / song.beatsPerBar)));
  const line = Math.floor((bar / section.bars) * section.lines.length);

  // Durante la cuenta lo pendiente es la entrada misma, no un salto pedido.
  const pending = moving && !status.pending?.looped ? status.pending : null;
  const wanted = pending && sectionAt(song, pending.target);
  const queued =
    wanted === null
      ? null
      : {
          section: wanted,
          soon: intent.soon,
          beats:
            pending?.lead == null
              ? null
              : Math.max(1, Math.ceil((pending.lead + status.position - heard) / beatFrames)),
        };
  const repeating = !stopped && status.looping !== null;
  const following = index + 1 < song.sections.length ? index + 1 : null;

  return {
    mode: padOnly ? "padOnly" : moving ? "playing" : counting ? "countIn" : "waiting",
    ending: status.ending,
    section: index,
    bar: stopped ? 0 : bar,
    beat: stopped ? -1 : inBar,
    line: stopped ? 0 : line,
    countdown: counting ? Math.max(1, -beats) : 0,
    repeating,
    next: queued ? queued.section : following,
    queued,
  };
}
