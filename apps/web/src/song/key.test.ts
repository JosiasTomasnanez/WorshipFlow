import { describe, expect, it } from "vitest";
import { distance, isMinor, raised, raisedChords, raisedLine, tonic, usualName } from "./key";

describe("los tonos", () => {
  it("se entienden como los escriba cada uno", () => {
    expect(["C", "D", "F#m", "Gb", "Bb", "Cb"].map(tonic)).toEqual([0, 2, 6, 6, 10, 11]);
    expect(tonic("")).toBeNull();
    expect(["Am", "F#m", "A", "Bb"].map(isMinor)).toEqual([true, true, false, false]);
  });

  it("al subirlos o bajarlos tienen el nombre de siempre", () => {
    const up = (keys: string[], semitones: number) => keys.map((key) => raised(key, semitones));
    expect(up(["D", "B", "Bb", "Am", "F#m"], 1)).toEqual(["Eb", "C", "B", "Bbm", "Gm"]);
    expect(up(["D", "C", "Em", "Am"], -1)).toEqual(["Db", "B", "Ebm", "G#m"]);
    expect(raised("D", -6)).toBe("Ab");
    // Sin moverlo no se le cambia el nombre, aunque sea raro.
    expect(raised("D#", 0)).toBe("D#");
    expect(raised("", 3)).toBe("");
    expect(["D#", "A#m", "Dbm", "Cb", ""].map(usualName)).toEqual(["Eb", "Bbm", "C#m", "B", ""]);
  });

  it("para ir de uno a otro se toma el camino más corto", () => {
    expect(distance("D", "C")).toBe(-2);
    expect(distance("D", "E")).toBe(2);
    expect(distance("B", "C")).toBe(1);
    expect(distance("C", "B")).toBe(-1);
    expect(distance("Am", "F#m")).toBe(-3);
    // A la mitad justa da lo mismo: se baja, que a una congregación le queda más cómodo.
    expect(distance("D", "Ab")).toBe(-6);
    expect(distance("D", "D")).toBe(0);
    expect(distance("", "D")).toBe(0);
    for (const from of ["C", "Eb", "F#", "B"]) {
      for (let shift = -6; shift < 6; shift++)
        expect(distance(from, raised(from, shift))).toBe(shift);
    }
  });
});

describe("los acordes, en otro tono", () => {
  it("cambian todos, con el bajo y lo que tengan agregado", () => {
    expect(raisedChords("D A/C# Bm7 Gsus4", -2, "C")).toBe("C G/B Am7 Fsus4");
    expect(raisedChords("D A/C# Bm7 Gsus4", 1, "Eb")).toBe("Eb Bb/D Cm7 Absus4");
    expect(raisedChords("D  A", 4, "F#")).toBe("F#  C#");
    expect(raisedChords("D A", 0, "D")).toBe("D A");
  });

  it("lo que no es un acorde queda igual", () => {
    expect(raisedChords("N.C. D | A x2 %", 2, "E")).toBe("N.C. E | B x2 %");
  });

  it("en la letra cambian solo los que están entre corchetes", () => {
    expect(raisedLine("[D]Do re [A]mi, [Bm][G]La", 2, "E")).toBe("[E]Do re [B]mi, [C#m][A]La");
    expect(raisedLine("A la vida", 2, "E")).toBe("A la vida");
  });
});
