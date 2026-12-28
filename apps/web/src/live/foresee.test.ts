import { describe, expect, it } from "vitest";
import { foresee, rows, type Verse } from "./foresee";

describe("cuántos renglones ocupa una frase", () => {
  it("se dobla cuando la palabra que sigue no entra", () => {
    expect(rows([2, 2, 2], 6)).toBe(1);
    expect(rows([2, 2, 2], 5)).toBe(2);
    expect(rows([2, 2, 2], 3)).toBe(3);
  });

  it("si una palabra no entra ni sola, no hay manera", () => {
    expect(rows([2, 7, 2], 6)).toBe(Number.POSITIVE_INFINITY);
  });

  it("una frase vacía también ocupa su lugar", () => {
    expect(rows([], 6)).toBe(1);
  });
});

describe("con qué tamaño entra la letra", () => {
  /** Mide 10 de largo y 2 de alto, más 1 al costado y medio abajo. */
  const verse: Verse = { words: [3, 3, 4], row: 2, beside: 1, below: 0.5 };
  const halves = [
    [verse, verse],
    [verse, verse],
  ];

  it("en una columna, un renglón abajo del otro", () => {
    // Cuatro renglones de 2,5 por 20 son 200 de alto, y 11 por 20 son 220 de ancho.
    expect(foresee(halves, { width: 220, height: 200, between: 0 })(20, 1)).toBe(true);
    expect(foresee(halves, { width: 220, height: 199, between: 0 })(20, 1)).toBe(false);
    // Con un poco menos de ancho cada uno se dobla, y ya son 4,5.
    expect(foresee(halves, { width: 219, height: 359, between: 0 })(20, 1)).toBe(false);
    expect(foresee(halves, { width: 219, height: 360, between: 0 })(20, 1)).toBe(true);
  });

  it("en dos, manda la columna más alta", () => {
    const place = { width: 460, height: 100, between: 20 };
    expect(foresee(halves, place)(20, 2)).toBe(true);
    expect(foresee(halves, place)(20, 1)).toBe(false);
    expect(foresee([[verse, verse, verse], [verse]], place)(20, 2)).toBe(false);
    // La separación también ocupa.
    expect(foresee(halves, { ...place, between: 21 })(20, 2)).toBe(false);
  });
});
