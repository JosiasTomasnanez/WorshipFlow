import { describe, expect, it } from "vitest";
import { isBetweenChords, isChord, pitch, transposed } from "./chord";

const words = (text: string) => text.split(" ");

describe("qué es un acorde", () => {
  it("los de siempre, con letras o con Do Re Mi", () => {
    const all = words(
      "C Am F#m7 Bb G/B D2/F# Cadd9 Csus Gsus4 A7sus4 Cmaj7 Cmaj7(#11) Bm7b5 F#m7(b5) C° Cdim7 Caug C+ C- Cø7 " +
        "C5 C6/9 C13 E7(b9) E7sus4(b9) C7alt Cno3 C(no3) Cm(maj7) Emi Cmi7 Cma7 E♭ F♯m (G) [G] (D/F#) G* " +
        "Do Rem Mi7 Fa#m Solsus4 La/Do# Sib Fadd9 Faug",
    );
    for (const chord of all) expect(isChord(chord), chord).toBe(true);
  });

  it("una palabra no, aunque empiece como uno", () => {
    const all = words(
      "Dios Amor Ama Rema Lama Mima Gloria Con En De Da Es Ese Eco Fe Go Gol Bis Cada Solo Sion Dame Haz H " +
        "santo do re la C7+ (G G) N.C. x2 | % 1 IV",
    );
    for (const word of all) expect(isChord(word), word).toBe(false);
  });

  it("entre uno y otro puede haber barras, puntos o las veces que va", () => {
    for (const mark of words("| || |: :| % / // - . ... x2 (x2) 2x N.C. NC")) {
      expect(isBetweenChords(mark), mark).toBe(true);
    }
    for (const word of ["", ...words("x xx a 2 (2) bis Santo")]) {
      expect(isBetweenChords(word), word).toBe(false);
    }
  });
});

it("la altura de una nota no depende de cómo se la escriba", () => {
  expect(words("C Do B# Dbb C# Db Reb Do♯ Fa Cb Si").map(pitch)).toEqual([
    ...[0, 0, 0, 0, 1, 1, 1, 1, 5, 11, 11],
  ]);
  expect(pitch("H")).toBeNull();
  expect(pitch("")).toBeNull();
});

describe("en otro tono", () => {
  /** Las doce notas, una por una, como se llaman en ese tono. */
  const names = (key: string, bass = "") =>
    Array.from({ length: 12 }, (_, up) => transposed(`C${bass}`, up, key)).join(" ");

  it("cada tecla negra se llama como se usa ahí", () => {
    expect(names("C")).toBe("C C# D Eb E F F# G Ab A Bb B");
    expect(names("D")).toBe("C C# D D# E F F# G G# A Bb B");
    expect(names("E")).toBe("C C# D D# E F F# G G# A A# B");
    expect(names("F")).toBe("C Db D Eb E F F# G Ab A Bb B");
    expect(names("Ab")).toBe("C Db D Eb E F Gb G Ab A Bb B");
    // Un tono menor, como el mayor que tiene las mismas notas, con su séptima subida.
    expect(names("Am")).toBe("C C# D Eb E F F# G G# A Bb B");
    expect(names("Cm")).toBe("C Db D Eb E F Gb G Ab A Bb B");
    // Sin saber el tono, como en Do.
    expect(names("")).toBe(names("C"));
  });

  it("el bajo de Mi con Sol sostenido no es un La bemol", () => {
    expect(transposed("D/F#", 2, "C")).toBe("E/G#");
    expect(transposed("Gb", 2, "C")).toBe("Ab");
    expect(transposed("A/C#", 2, "Am")).toBe("B/D#");
    expect(transposed("Fa/La", 4, "F")).toBe("La/Do#");
  });

  it("ida y vuelta da lo mismo", () => {
    for (const chord of words("C#m7 F#/A# (G) Dm7(b5) Fadd9 Gsus4/7")) {
      for (let up = -11; up < 12; up++) {
        const there = transposed(chord, up, "E");
        expect(isChord(there), there).toBe(true);
        expect(transposed(there, -up, "E"), chord).toBe(chord);
      }
    }
  });
});
