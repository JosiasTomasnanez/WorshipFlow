import { describe, expect, it } from "vitest";
import { joined, segments } from "./brackets";
import { fromTwoRows, onTwoRows } from "./paper";

const read = (text: string) => fromTwoRows(text.split("\n"));
const write = (line: string) => onTwoRows(segments(line));

describe("los acordes adentro del renglón", () => {
  it("lo cortan donde cae cada uno", () => {
    expect(segments("Oh [C]glo[F#m7]ria")).toEqual([
      { chord: null, text: "Oh " },
      { chord: "C", text: "glo" },
      { chord: "F#m7", text: "ria" },
    ]);
    expect(segments("[C][G]Santo")).toEqual([
      { chord: "C", text: "" },
      { chord: "G", text: "Santo" },
    ]);
    expect(segments("")).toEqual([]);
    expect(segments("[]hola")).toEqual([{ chord: null, text: "hola" }]);
  });

  it("y se arma de nuevo igual", () => {
    for (const line of ["Santo [C]", "[C]a [F#m7]b", "[C] [G] [Am]", "nada", ""]) {
      expect(joined(segments(line))).toBe(line);
    }
  });
});

describe("como en papel", () => {
  it("cada acorde va arriba de su sílaba", () => {
    expect(write("Oh [C]glo[F#m7]ria [G]a [Am]Dios")).toBe("   C  F#m7 G Am\nOh gloria  a Dios");
    expect(write("Sin acordes")).toBe("Sin acordes");
    expect(write("[C] [G]")).toBe("C G");
  });

  it("si no entran, se estira la letra, y al leerla vuelve a ser la misma", () => {
    expect(write("[F#m7]a[G]mor")).toBe("F#m7 G\na____mor");
    for (const line of [
      ...["[F#m7]a[G]mor", "[Cmaj7]y [D/F#]a [G]ti", "[C]Santo [G]es", "[C][G]Santo", "Santo [C]"],
      ...["[F#m7]a[G#m7]mo[Bm7(b5)]o[E]or", "Oh [C]glo[F#m7]ria", "[C] [G]", "y [C] [G]"],
    ]) {
      expect(read(write(line)).join("\n").replaceAll(" ", ""), line).toBe(line.replaceAll(" ", ""));
    }
  });

  it("al leer, los acordes de arriba entran en el renglón de abajo", () => {
    expect(read("C   G\nSanto santo")).toEqual(["[C]Sant[G]o santo"]);
    expect(read("      G\nSanto santo")).toEqual(["Santo [G]santo"]);
    // Después de que termina la letra, uno atrás del otro.
    expect(read("          C      G\nHola")).toEqual(["Hola [C] [G]"]);
    // Las barras y los signos no son acordes.
    expect(read("C  |  G\nSanto santo")).toEqual(["[C]Santo [G]santo"]);
  });

  it("los que no tienen letra abajo quedan solos", () => {
    expect(read("C G Am\nF G x2\n\nSanto")).toEqual(["[C] [G] [Am]", "[F] [G]", "Santo"]);
    expect(read("C G\n\nSanto")).toEqual(["[C] [G]", "Santo"]);
  });
});
