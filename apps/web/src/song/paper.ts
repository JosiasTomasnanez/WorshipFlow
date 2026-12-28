/** Como se escribe en papel: los acordes en un renglón, y la letra en el de abajo. */
import { joined, type Segment } from "./brackets";
import { isBetweenChords, isChord } from "./chord";

/** Un renglón que son solo acordes. */
function isMusic(row: string): boolean {
  const words = row.trim().split(/\s+/);
  return words.some(isChord) && words.every((word) => isChord(word) || isBetweenChords(word));
}

/** Estira una palabra para que entre el acorde. Nadie canta un guion bajo: al leerla de vuelta se lo saca. */
const STRETCH = "_";

/** Pone cada acorde arriba de la sílaba en la que cae. */
export function onTwoRows(line: readonly Segment[]): string {
  let chords = "";
  let words = "";
  for (const { chord, text } of line) {
    if (chord && isChord(chord)) {
      // Entre dos acordes tiene que quedar aire. Si la letra es más corta, se la estira.
      const free = chords ? chords.length + 1 : 0;
      const inside = /\S$/.test(words) && /^\S/.test(text);
      words = words.padEnd(free, inside ? STRETCH : " ");
      chords = chords.padEnd(words.length) + chord;
    } else if (chord) words += `[${chord}]`;
    words += text;
  }
  return [chords, words.trimEnd()].filter((row) => row.trim()).join("\n");
}

/** Mete los acordes de un renglón en el de abajo, cada uno en el lugar que tenía arriba. */
function merged(chords: string, words: string): string {
  let line = "";
  let from = 0;
  for (const { 0: chord, index } of chords.matchAll(/\S+/g)) {
    if (!isChord(chord)) continue;
    // Después de que termina la letra, van uno atrás del otro.
    line += `${words.slice(from, index)}${index > words.length ? " " : ""}[${chord}]`;
    from = index;
  }
  return line + words.slice(from);
}

const neat = (line: string) => line.replaceAll(STRETCH, "").replace(/\s+/g, " ").trim();

/** Lee varios renglones escritos así, y deja cada uno con los acordes adentro. */
export function fromTwoRows(rows: readonly string[]): string[] {
  const lines: string[] = [];
  for (let at = 0; at < rows.length; at++) {
    const row = rows[at] as string;
    const next = rows[at + 1];
    if (!isMusic(row)) lines.push(neat(row));
    else if (next?.trim() && !isMusic(next)) {
      lines.push(neat(merged(row, next)));
      at++;
    } else {
      const alone = row.split(/\s+/).filter(isChord);
      lines.push(neat(joined(alone.map((chord) => ({ chord, text: " " })))));
    }
  }
  return lines.filter(Boolean);
}
