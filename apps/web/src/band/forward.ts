import type { Status, Timeline } from "../audio/protocol";

/** En qué andaba el motor, y el cuadro que se estaba oyendo en ese mismo instante. */
export interface Moment {
  status: Status;
  heard: number;
}

interface Mark {
  start: number;
  early: number;
  again: number;
  until: number;
  hold: boolean;
}

type Pending = NonNullable<Status["pending"]>;

/** Las partes como las usa el motor: en cuadros enteros, y con lo que no se dijo ya resuelto. */
const known = new WeakMap<Timeline, readonly Mark[]>();

function marksOf(timeline: Timeline): readonly Mark[] {
  const found = known.get(timeline);
  if (found) return found;
  const { sections, length } = timeline;
  const marks = sections.map(
    ({ start, early, again = start, until, hold = false }, index): Mark => {
      const end = sections[index + 1]?.start ?? length;
      return {
        start: Math.round(start),
        early: Math.round(early),
        again: Math.round(again),
        until: Math.round(Math.min(until ?? end, end)),
        hold,
      };
    },
  );
  known.set(timeline, marks);
  return marks;
}

/** Cuánto falta para saltar: antes del compás, si la parte se adelanta y todavía hay tiempo. */
const leap = (lead: number, early: number) => (lead >= early ? lead - early : lead);

/** Más vueltas que estas no da ninguna canción: son horas en la misma parte. */
const MOST = 5000;

/**
 * En qué va a andar el motor dentro de `frames` cuadros, si nadie toca nada.
 *
 * Es lo que hace que la red no se note: cada pantalla recibe a qué hora iba por dónde, y desde ahí sigue sola.
 * Los saltos y las repeticiones ya están decididos antes de que pasen, así que ocurren en todas al mismo tiempo.
 * Hace lo mismo que `wf-engine`, y las pruebas lo comparan con él.
 */
export function forward(timeline: Timeline, now: Moment, frames: number): Moment {
  const { status, heard } = now;
  if (status.phase === "stopped" || frames <= 0) return now;
  const marks = marksOf(timeline);
  /** Lo que tarda en oírse lo que ya se calculó. */
  const lag = status.position - heard;
  let { phase, position, entry, pending, queued, looping } = status;
  let left = frames;

  const then = (): Moment => ({
    status: { ...status, phase, position, entry, pending, queued, looping },
    heard: position - lag,
  });
  const sectionAt = (frame: number) => marks.findLastIndex(({ start }) => start <= frame);
  const early = (frame: number) => marks.find(({ start }) => start === frame)?.early ?? 0;
  /** Al llegar a una que da vueltas sola, las da. */
  const enter = (section: number) => {
    if (marks[section]?.hold) looping = section;
    return section;
  };

  if (phase === "countIn") {
    const step = Math.min(left, entry - position);
    position += step;
    left -= step;
    if (pending?.lead != null) pending = { ...pending, lead: pending.lead - step };
    if (position < entry) return then();
    phase = "playing";
    pending = null;
  }
  let inside = sectionAt(Math.max(position, entry));
  if (status.phase === "countIn") enter(inside);

  for (let step = 0; left > 0 && step < MOST; step++) {
    if (!pending && queued !== null) {
      // Lo que se había pedido antes de entrar. Cuándo es, lo dice el motor cuando llega.
      pending = { target: queued, lead: null, looped: false };
      queued = null;
    }
    pending ??= around(timeline, marks, looping, inside, position);
    const ahead = pending?.lead == null ? null : { ...pending, lead: pending.lead };
    const jump = ahead ? leap(ahead.lead, early(ahead.target)) : Infinity;
    const next = (marks[inside + 1]?.start ?? Infinity) - position;
    const end = timeline.length - position;
    const run = Math.max(0, Math.min(left, jump, next, end));
    position += run;
    left -= run;
    if (ahead) pending = { ...ahead, lead: ahead.lead - run };
    if (left <= 0) break;
    if (ahead && run === jump) {
      position = ahead.target - (ahead.lead - run);
      entry = ahead.target;
      pending = null;
      if (!ahead.looped) {
        looping = null;
        inside = enter(sectionAt(entry));
      }
    } else if (run === next) {
      inside = enter(inside + 1);
    } else {
      // Terminó la canción: queda parada en el principio.
      const over = { ...status, phase: "stopped", position: 0, entry: 0 } as const;
      return {
        status: {
          ...over,
          pending: null,
          queued: null,
          looping: null,
          ending: false,
          lowered: false,
        },
        heard: 0,
      };
    }
  }
  return then();
}

/** Cuándo vuelve a empezar la parte que se repite, si se está en ella. */
function around(
  { sampleRate, beats }: Timeline,
  marks: readonly Mark[],
  looping: number | null,
  inside: number,
  position: number,
): Pending | null {
  const mark = looping === inside ? marks[inside] : undefined;
  if (!mark) return null;
  const earliest = position + Math.floor(sampleRate / 100);
  // Si para dar la vuelta donde corresponde ya no hay tiempo, en el compás que sigue.
  const turn =
    mark.until >= earliest
      ? mark.until
      : beats.find(({ frame, downbeat }) => downbeat && Math.round(frame) >= earliest)?.frame;
  if (turn === undefined) return null;
  return { target: mark.again, lead: Math.round(turn) - position, looped: true };
}
