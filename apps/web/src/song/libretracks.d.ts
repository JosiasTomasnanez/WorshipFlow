/**
 * Lo que usamos de `vendor/libretracks`. Se declara acá porque ese código se compila con sus
 * propias reglas, más flexibles que las nuestras.
 */
declare module "@libretracks/chordChart" {
  export interface ChartSegment {
    chord: string | null;
    text: string;
  }
  export type ChartLine =
    { kind: "lyrics"; segments: ChartSegment[] } | { kind: "comment" | "tab"; text: string };
  /** Lee `[C]letra con [F]acordes`. */
  export function parseLyricLine(line: string): ChartSegment[];
  export function serializeLyricLine(segments: readonly ChartSegment[]): string;
  /** «CORO», «[Verse 1]» o «Puente x2:», si el renglón no dice otra cosa. */
  export function parseSectionHeader(row: string): { label: string } | null;
}

declare module "@libretracks/chordNotation" {
  /** Como lo escriban: `F#m7`, `Fa#m7`, `(D/F#)`. */
  export function isChord(word: string): boolean;
  /** Lo que puede ir entre acordes sin ser uno: `|`, `%`, `x2`. */
  export function isChordLineFiller(word: string): boolean;
  /** Si en ese tono las teclas negras se escriben con bemoles. */
  export function keyPrefersFlats(key: string): boolean;
  /** Lo que no es un acorde vuelve igual. */
  export function transposeChord(chord: string, semitones: number, flats: boolean): string;
}

declare module "@libretracks/chartImport" {
  /** «INTRO: C G» pasa a ser un título y, abajo, sus acordes. */
  export function splitSectionHeaderLines(text: string, chordPro: false): string;
  /** Los acordes van entre corchetes adentro de la letra, y no en el renglón de arriba. */
  export function looksLikeChordPro(text: string): boolean;
}

declare module "@libretracks/plainChart" {
  import type { ChartLine } from "@libretracks/chordChart";
  /** Como en papel: los acordes en un renglón, y la letra en el de abajo. */
  export function sectionToPlain(section: { lines: readonly ChartLine[] }): string;
  export function plainToSectionLines(text: string): ChartLine[];
}

declare module "@libretracks/sectionVocab" {
  /** «Estrofa 2» es un verso, el 2. Lo que no se conoce es `null`. */
  export function canonicalLabel(
    text: string,
    context: "header",
  ): { kind: string; number: number | null } | null;
  /** Distintos nombres para lo mismo: un interludio y un instrumental son de la misma familia. */
  export function sectionFamily(kind: string | undefined): string | null;
  /** Suele ir sin letra. */
  export function isLyricless(kind: string | undefined): boolean;
}

declare module "@libretracks/pasteSong" {
  import type { ChartLine } from "@libretracks/chordChart";
  export interface PastedBlock {
    label: string | null;
    lines: ChartLine[];
  }
  export function splitPastedSong(text: string): PastedBlock[];
}
