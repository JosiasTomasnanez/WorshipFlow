/** Un renglón de letra con los acordes adentro, entre corchetes: `[C]Santo, [F]santo`. */

export interface Segment {
  /** El acorde que cae al principio de este pedazo. */
  chord: string | null;
  text: string;
}

/** Separa el renglón donde cambia el acorde. */
export function segments(line: string): Segment[] {
  const found: Segment[] = [];
  let chord: string | null = null;
  let from = 0;
  const close = (to: number) => {
    const text = line.slice(from, to);
    if (text || chord !== null) found.push({ chord, text });
  };
  for (const mark of line.matchAll(/\[([^\]]*)\]/g)) {
    close(mark.index);
    chord = mark[1]?.trim() || null;
    from = mark.index + mark[0].length;
  }
  close(line.length);
  return found;
}

/** Lo contrario. */
export const joined = (all: readonly Segment[]) =>
  all.map(({ chord, text }) => (chord ? `[${chord}]${text}` : text)).join("");
