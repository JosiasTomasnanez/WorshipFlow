import { describe, expect, it } from "vitest";
import { leftText, pace } from "./pace";

describe("cuánto falta para que termine de separar", () => {
  it("sale de lo que llevó hasta ahora", () => {
    const left = pace(0, 1000);
    expect(left(0.25, 61_000)).toBeCloseTo(180);
    expect(left(1, 241_000)).toBe(0);
  });

  it("si retoma, no cuenta lo que ya estaba hecho", () => {
    expect(pace(0.5, 0)(0.75, 60_000)).toBeCloseTo(60);
  });

  it("al principio no se anima", () => {
    expect(pace(0, 0)(0.3, 5000)).toBeNull();
    expect(pace(0, 0)(0.01, 60_000)).toBeNull();
  });

  it("lo dice en minutos redondos", () => {
    expect([5, 44, 50, 89, 91, 600].map(leftText)).toEqual([
      "Falta menos de un minuto",
      "Falta menos de un minuto",
      "Falta alrededor de un minuto",
      "Falta alrededor de un minuto",
      "Faltan unos 2 minutos",
      "Faltan unos 10 minutos",
    ]);
  });
});
