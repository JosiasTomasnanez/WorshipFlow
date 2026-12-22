/**
 * Lo que usamos de `vendor/libretracks`. Se declara acá porque ese código se compila con sus
 * propias reglas, más flexibles que las nuestras.
 */
declare module "@libretracks/chordChart" {
  export interface ChartSegment {
    chord: string | null;
    text: string;
  }
  /** Lee `[C]letra con [F]acordes`. */
  export function parseLyricLine(line: string): ChartSegment[];
}
