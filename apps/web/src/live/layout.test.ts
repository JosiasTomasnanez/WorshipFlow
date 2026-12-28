import { describe, expect, it } from "vitest";
import { draw } from "../ui/wave";
import { split, stripWidth } from "./layout";

describe("las filas del mapa", () => {
  it("son una sola si entran todas las partes", () => {
    expect(split([50, 50, 50], 150)).toEqual([[0, 1, 2]]);
  });

  it("son las menos posibles, y parejas", () => {
    // Llenando de a una quedarían cinco arriba y una sola abajo.
    expect(split([20, 20, 20, 20, 20, 20], 100)).toEqual([
      [0, 1, 2],
      [3, 4, 5],
    ]);
    expect(split([90, 10, 10, 10, 60, 10], 120)).toEqual([
      [0, 1],
      [2, 3, 4, 5],
    ]);
  });

  it("no pierden ninguna parte, tampoco una que no entra ni sola", () => {
    const sizes = Array.from({ length: 40 }, (_, n) => 40 + ((n * 37) % 90));
    const rows = split([...sizes, 900, 30], 600);
    expect(rows.flat()).toEqual(Array.from({ length: 42 }, (_, n) => n));
    const wide = rows.filter((row) => row.reduce((sum, n) => sum + (sizes[n] ?? 0), 0) > 600);
    expect(wide).toEqual([]);
  });
});

describe("las tiras de la mezcla", () => {
  it("se reparten el lugar si entran todas", () => {
    expect(stripWidth(700, 400, 10)).toBeUndefined();
  });

  it("si no, asoma una parte de la que sigue", () => {
    for (let room = 200; room < 1500; room += 7) {
      const strip = stripWidth(room, 400, 40) as number;
      expect(strip).toBeGreaterThanOrEqual(64);
      const seen = (room % (strip + 6)) / strip;
      expect(seen).toBeCloseTo(0.4, 5);
    }
  });

  it("con los botones al costado de la perilla, cada una necesita más ancho", () => {
    // Diez tiras de 64 entran en 700; de 76, no.
    expect(stripWidth(700, 303, 10)).toBeGreaterThanOrEqual(76);
    expect(stripWidth(820, 303, 10)).toBeUndefined();
    // En un celu chico acostado van de a dos.
    expect(stripWidth(820, 159, 10)).toBeGreaterThanOrEqual(108);
  });
});

describe("el dibujo del sonido", () => {
  const lines = (path: string) => path.split("M").slice(1);

  it("usa todo el ancho, con una raya por dato o las que entren", () => {
    const few = lines(draw([100, 50, 0], { width: 102, height: 22 }, 2, 2));
    expect(few).toEqual(["1.0 1.0V21.0", "51.0 6.0V16.0", "101.0 10.0V12.0"]);
    expect(lines(draw(Array(500).fill(80), { width: 102, height: 22 }, 2, 2))).toHaveLength(26);
  });

  it("cuando junta varios datos se queda con el más fuerte", () => {
    expect(lines(draw([0, 100, 0, 0], { width: 6, height: 22 }, 2, 2))).toEqual([
      "1.0 1.0V21.0",
      "5.0 10.0V12.0",
    ]);
  });

  it("sin lugar no dibuja nada", () => {
    expect(draw([50], { width: 0, height: 20 }, 2, 2)).toBe("");
    expect(draw([50], { width: 90, height: 2 }, 2, 2)).toBe("");
    expect(draw([], { width: 90, height: 20 }, 2, 2)).toBe("");
  });
});
