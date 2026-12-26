import { kindOf } from "../song/arrangement";
import { type Recording, UNTITLED } from "../song/recording";
import {
  closed,
  type LaidPiece,
  laidOut,
  longer,
  type Meter,
  type Piece,
  quarters,
  type Row,
  type Score,
  type Strength,
  type Style,
  shorter,
  type Turn,
  withBar,
} from "../song/score";
import { composed, mentioned, reread } from "../song/sheet";
import { type Color, colorsIn, painted } from "../song/tone";
import { recall, remember } from "../ui/memory";
import { EVERYONE } from "./compose";

/** Una canción que se está escribiendo. Cada cambio devuelve otra. */
export interface Draft {
  title: string;
  credits: string;
  score: Score;
  /** El tempo venía escrito, o ya lo pusieron. */
  timed: boolean;
  /** Cómo toca la banda lo eligieron. Si no, sale del tempo. */
  styled: boolean;
}

/** La dirección de una que todavía no existe. */
export const NEW = "nueva";

const FOUR: Meter = { beatsPerBar: 4, beatUnit: 4 };
/** Con el que se empieza si nadie dijo ninguno, en golpes por minuto. */
const USUAL_TEMPO = 75;

/** Cómo suele tocarse a cada tempo. */
const styleAt = (tempo: number): Style =>
  tempo < 85 ? "calm" : tempo < 120 ? "steady" : "driving";

/** Golpes por minuto, como lo marca el pie. */
export const tempoOf = (score: Score) => Math.round(score.bpm / quarters(1, score));

export const meterOf = ({ beatsPerBar, beatUnit }: Meter) => `${beatsPerBar}/${beatUnit}`;

/** De la hoja que pegaron. Si ya había una, lo que no es la letra queda como estaba. */
export function begun(text: string, before?: Draft): Draft {
  const { title = "", credits = "", tempo, meter = FOUR } = mentioned(text);
  const parts = composed(text);
  if (before) {
    const colors = colorsIn(before.score.pieces);
    const pieces = parts.pieces.map((one) => ({ ...one, color: colors.get(one.name) }));
    return {
      ...before,
      title: before.title || title,
      credits: before.credits || credits,
      score: closed({ ...before.score, ...parts, pieces, each: undefined }),
    };
  }
  const pace = tempo ?? USUAL_TEMPO;
  return {
    title,
    credits,
    score: closed({
      bpm: quarters(pace, meter),
      beatsPerBar: meter.beatsPerBar,
      beatUnit: meter.beatUnit,
      style: styleAt(pace),
      band: EVERYONE,
      ...parts,
    }),
    timed: tempo !== undefined,
    styled: false,
  };
}

/** Una que ya se armó, para cambiarle algo. */
export const reopened = ({ title, credits }: Recording, score: Score): Draft => ({
  title: title === UNTITLED ? "" : title,
  credits,
  score,
  timed: true,
  styled: true,
});

const scored = (draft: Draft, news: Partial<Score>): Draft => ({
  ...draft,
  score: { ...draft.score, ...news },
});

// Para toda la canción

export function paced(draft: Draft, tempo: number): Draft {
  const { score, styled } = draft;
  const style = styled ? score.style : styleAt(tempo);
  return { ...scored(draft, { bpm: quarters(tempo, score), style }), timed: true };
}

/** En otro compás, con el pie igual de rápido. La cumbia va siempre de a cuatro. */
export function metered(draft: Draft, meter: Meter): Draft {
  const tempo = tempoOf(draft.score);
  const { beatsPerBar, beatUnit } = meter;
  const only = draft.score.style === "cumbia" && beatsPerBar !== 4;
  const style = only ? styleAt(tempo) : draft.score.style;
  return scored(draft, { bpm: quarters(tempo, meter), beatsPerBar, beatUnit, style });
}

export const styled = (draft: Draft, style: Style): Draft => ({
  ...scored(draft, { style }),
  styled: true,
});

/** Con otro largo para todos los renglones que se cantan, también los que tenían elegido el suyo. */
export const stretched = (draft: Draft, each: number): Draft =>
  scored(draft, {
    each,
    pieces: draft.score.pieces.map((piece) => ({ ...piece, each: undefined })),
  });

// El orden

export function moved(draft: Draft, from: number, to: number): Draft {
  const order = [...draft.score.order];
  const [turn] = order.splice(from, 1);
  if (!turn) return draft;
  order.splice(to, 0, turn);
  return scored(draft, { order });
}

/** Otra vez la misma parte, justo después. */
export function repeated(draft: Draft, at: number): Draft {
  const { order } = draft.score;
  const turn = order[at];
  if (!turn) return draft;
  return scored(draft, { order: order.toSpliced(at + 1, 0, { piece: turn.piece }) });
}

/** La parte no se borra: se la puede volver a agregar. */
export const dropped = (draft: Draft, at: number): Draft =>
  scored(draft, { order: draft.score.order.toSpliced(at, 1) });

export const forced = (draft: Draft, at: number, strength: Strength): Draft =>
  scored(draft, {
    order: draft.score.order.map((turn, index) => (index === at ? { ...turn, strength } : turn)),
  });

/** Suma una parte antes del final, si hay uno. Devuelve también en qué lugar quedó. */
export function appended(draft: Draft, piece: number): [Draft, number] {
  const { order, pieces } = draft.score;
  const last = pieces[order.at(-1)?.piece ?? -1];
  const at = last && kindOf(last.name) === "ending" ? order.length - 1 : order.length;
  return [scored(draft, { order: order.toSpliced(at, 0, { piece }) }), at];
}

/** Una nueva, sin nada escrito. Si ya hay una que se llama así, es esa. */
export function invented(draft: Draft, name: string, color?: Color): [Draft, number] {
  const { pieces } = draft.score;
  const known = pieces.findIndex((piece) => piece.name === name);
  const all = known >= 0 ? pieces : [...pieces, { name, rows: [] }];
  return appended(
    scored(draft, { pieces: painted(all, name, color) }),
    known >= 0 ? known : pieces.length,
  );
}

/** Cuántas veces se toca una parte. */
export const timesOf = ({ order }: Score, piece: number) =>
  order.filter((turn) => turn.piece === piece).length;

// Lo que tiene cada parte

/** Una de las veces pasa a ser una parte aparte, igual pero que se puede cambiar sola. */
export function separated(draft: Draft, at: number): Draft {
  const { order, pieces } = draft.score;
  const turn = order[at];
  const own = turn && pieces[turn.piece];
  if (!own) return draft;
  const laid = laidOut(draft.score)[turn.piece];
  const copy = laid?.from === null ? own : { ...own, rows: laid?.rows ?? own.rows };
  return scored(draft, {
    pieces: [...pieces, copy],
    order: order.with(at, { ...turn, piece: pieces.length }),
  });
}

const changed = (draft: Draft, piece: number, change: (own: Piece) => Piece): Draft =>
  scored(draft, {
    pieces: draft.score.pieces.map((own, index) => (index === piece ? change(own) : own)),
  });

export function named(draft: Draft, piece: number, name: string, color?: Color): Draft {
  const { pieces } = changed(draft, piece, (own) => ({ ...own, name })).score;
  return scored(draft, { pieces: painted(pieces, name, color) });
}

export const reworded = (draft: Draft, piece: number, text: string) =>
  changed(draft, piece, (own) => ({ ...own, rows: reread(own.rows, text) }));

/** Con otro largo para todos los renglones de una parte: lo acomodado a mano se vuelve a repartir. */
export const paired = (draft: Draft, piece: number, each: number) =>
  changed(draft, piece, (own) => ({
    ...own,
    each,
    rows: rowsOf(draft, piece).map(({ text }) => ({ text })),
  }));

/** Los renglones como suenan. Si los acordes eran prestados, al cambiar algo pasan a ser suyos. */
function rowsOf({ score }: Draft, piece: number): readonly Row[] {
  const laid = laidOut(score)[piece];
  return laid?.from === null ? (score.pieces[piece]?.rows ?? []) : (laid?.rows ?? []);
}

function rerowed(
  draft: Draft,
  piece: number,
  row: number,
  change: (own: LaidPiece["rows"][0]) => Row,
) {
  const laid = laidOut(draft.score)[piece]?.rows[row];
  if (!laid) return draft;
  const rows = rowsOf(draft, piece).map((own, index) => (index === row ? change(laid) : own));
  return changed(draft, piece, (own) => ({ ...own, rows }));
}

export const barred = (draft: Draft, piece: number, row: number, bar: number, chords: string) =>
  rerowed(draft, piece, row, (own) => withBar(own, bar, chords));
export const lengthened = (draft: Draft, piece: number, row: number) =>
  rerowed(draft, piece, row, longer);
export const shortened = (draft: Draft, piece: number, row: number) =>
  rerowed(draft, piece, row, shorter);

// Lo que quedó sin armar

const KEY = "armando";

export const keepDraft = (id: string, draft: Draft | null) => remember(`${KEY} ${id}`, draft);

/** Lo que se estaba escribiendo la última vez, si sirve. */
export function draftOf(id: string): Draft | null {
  const saved = recall(`${KEY} ${id}`) as Partial<Draft> | null;
  const score = saved?.score as Partial<Score> | undefined;
  const whole =
    typeof saved?.title === "string" &&
    typeof saved.credits === "string" &&
    typeof score?.bpm === "number" &&
    Array.isArray(score.band) &&
    Array.isArray(score.order) &&
    Array.isArray(score.pieces) &&
    score.pieces.every((piece: Partial<Piece>) => Array.isArray(piece?.rows)) &&
    score.order.every((turn: Partial<Turn>) => score.pieces?.[turn?.piece ?? -1]);
  return whole ? (saved as Draft) : null;
}
