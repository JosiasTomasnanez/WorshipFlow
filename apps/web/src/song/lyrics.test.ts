import { describe, expect, it } from "vitest";
import type { Part } from "./arrangement";
import { kindOf } from "./arrangement";
import {
  barOf,
  inLetters,
  type Pasted,
  proposed,
  readPasted,
  rewritten,
  timed,
  withPasted,
  wordsOf,
  written,
} from "./lyrics";
import type { Recording } from "./recording";
import { partsByVoice } from "./suggest";

/** A 120, cada compás dura dos segundos. */
const song = (...parts: [name: string, bars: number][]): Recording => {
  let bar = 0;
  const cut = parts.map(([name, bars]): Part => {
    const part = { bar, name, kind: kindOf(name), early: 0 };
    bar += bars;
    return part;
  });
  return {
    id: "a",
    added: 0,
    title: "Prueba",
    credits: "",
    key: "D",
    otherKey: null,
    sampleRate: 48_000,
    sound: { start: 0, end: bar * 2, fades: bar * 2 },
    tracks: [],
    left: [],
    tempo: [{ start: 0, bpm: 120, beatsPerBar: 4, beatUnit: 4, bars: bar }],
    tempoSource: "click",
    first: 0,
    bars: bar,
    pickup: 0,
    parts: cut,
    partsSource: "ear",
    order: null,
    lines: [],
    chords: [],
    wave: [],
    spoken: [],
  };
};

const named = song(["Intro", 4], ["Verso 1", 8], ["Coro", 8], ["Verso 2", 8], ["Coro", 8]);
const NOBODY = new Map<number, number | null>();
const texts = (pasted: Pasted) => pasted.blocks.map(({ label, lines }) => [label, ...lines]);
const TITLED = `Intro: D | G A | Bm | G

VERSO 1
D      G
Primer renglón
A       D
Segundo renglón

CORO
Este es el coro
que se repite

Verso 2:
Tercer renglón
Cuarto renglón

Coro (x2)`;

describe("leer lo que pegan", () => {
  it("separa las partes por sus títulos, con los acordes en su sílaba", () => {
    expect(texts(readPasted(TITLED))).toEqual([
      ["Intro", "[D] [G] [A] [Bm] [G]"],
      ["Verso 1", "[D]Primer [G]renglón", "[A]Segundo [D]renglón"],
      ["Coro", "Este es el coro", "que se repite"],
      ["Verso 2", "Tercer renglón", "Cuarto renglón"],
    ]);
  });

  it("un título sin nada abajo repite lo de antes, y con x2 dos veces", () => {
    expect(readPasted(TITLED).sequence).toEqual([0, 1, 2, 3, 2, 2]);
  });

  it("el título puede venir entre corchetes, con los acordes al lado", () => {
    const [intro] = readPasted("[Intro] G D/F# Em7 C x2\n\n[Verso]\nG     D\nUno y dos").blocks;
    expect(intro?.label).toBe("Intro");
    expect(intro?.music?.bars).toEqual(["G", "D/F#", "Em7", "C", "G", "D/F#", "Em7", "C"]);
  });

  it("con los acordes adentro de la letra, uno que son solo acordes no se canta", () => {
    const { blocks } = readPasted("Intro: G | D\n\nVerso\n[G]Uno y [D]dos\n[Em]tres y [C]cuatro");
    expect(blocks[0]?.music).toEqual({ bars: ["G", "D"], marked: true });
    expect(blocks[1]?.lines).toEqual(["[G]Uno y [D]dos", "[Em]tres y [C]cuatro"]);
  });

  it("un renglón marcado con barras arriba de la letra dice cuándo entra cada acorde", () => {
    const [bridge] = readPasted("Puente\n| C | G | D  Em | % |\nCantamos esto").blocks;
    expect(bridge?.music).toBe(null);
    expect(bridge?.rows[0]?.music).toEqual({ bars: ["C", "G", "D Em", ""], marked: true });
    // Los mismos acordes sin barras, en otro lado, no dicen nada.
    const [, verse] = readPasted("Intro: G | D\n\nVerso\nG   D\nUno dos").blocks;
    expect(verse?.rows).toEqual([{ text: "[G]Uno [D]dos", music: null }]);
  });

  it("un acorde que cae entre dos palabras es de la que sigue", () => {
    expect(readPasted("Verso\n[G]Uno[D] dos [Em] tres [C]").blocks[0]?.lines).toEqual([
      "[G]Uno [D]dos  [Em]tres [C]",
    ]);
  });

  it("un coro escrito entero cada vez es uno solo", () => {
    const pasted = readPasted("uno\n\nCoro a coro,\ndos\n\ntres\n\ncoro a coro\nDos");
    expect(texts(pasted)).toEqual([
      [null, "uno"],
      [null, "Coro a coro,", "dos"],
      [null, "tres"],
    ]);
    expect(pasted.sequence).toEqual([0, 1, 2, 1]);
  });

  it("sin títulos, separa por los renglones en blanco", () => {
    const pasted = readPasted("uno\ndos\n\ntres\n\n\ncuatro");
    expect(texts(pasted)).toEqual([
      [null, "uno", "dos"],
      [null, "tres"],
      [null, "cuatro"],
    ]);
    expect(pasted.sequence).toEqual([0, 1, 2]);
  });

  it("lo que hay antes del primer título no es de ninguna parte", () => {
    const pasted = readPasted("Una canción\nAlguien\n\nVerso\nuno\n\nCoro\ndos");
    expect(pasted.sequence).toEqual([1, 2]);
  });

  it("entiende los acordes en Do Re Mi, también en mayúscula", () => {
    const wanted = [["Verso", "[D]Primer [G]renglón", "[A7]Segundo [Bm]renglón"]];
    expect(
      texts(readPasted("Verso\nRe     Sol\nPrimer renglón\nLa7     Sim\nSegundo renglón")),
    ).toEqual(wanted);
    expect(
      texts(readPasted("VERSO\nRE     SOL\nPrimer renglón\nLA7     SIm\nSegundo renglón")),
    ).toEqual(wanted);
  });

  it("entiende ChordPro", () => {
    const text = "{start_of_chorus}\n[G]Primer ren[D]glón\n[Do]Segundo\n{end_of_chorus}";
    expect(readPasted(text).blocks[0]?.lines).toEqual(["[G]Primer ren[D]glón", "[C]Segundo"]);
  });

  it("no pierde una letra que parece un acorde", () => {
    expect(texts(readPasted("La fe\nMi Dios\nSi hay más"))).toEqual([
      [null, "La fe", "Mi Dios", "Si hay más"],
    ]);
  });

  it("un texto vacío no tiene nada", () => {
    expect(readPasted(" \n\n ").blocks).toEqual([]);
  });
});

describe("los acordes en letras", () => {
  it("pasa los de Do Re Mi y deja los otros", () => {
    const chords = ["Do#m7/Fa", "Solb", "Sib", "Fadd9", "Faug", "F#m7/D#", "(La7)", "Re♭", "Mi*"];
    expect(chords.map(inLetters)).toEqual([
      "C#m7/F",
      "Gb",
      "Bb",
      "Fadd9",
      "Faug",
      "F#m7/D#",
      "A7",
      "Db",
      "E",
    ]);
  });
});

describe("qué va en cada parte", () => {
  const unnamed = song(
    ["Parte A", 4],
    ["Parte B", 8],
    ["Parte C", 8],
    ["Parte D", 8],
    ["Parte E", 2],
  );
  const pasted = readPasted("Verso 1\nuno\ndos\n\nCoro\ntres\ncuatro\n\nVerso 2\ncinco\nseis");

  it("las partes sin nombre toman el del texto, y las puntas sin letra son la introducción y el final", () => {
    const chosen = proposed(pasted, unnamed, NOBODY);
    const next = withPasted(unnamed, pasted, chosen);
    expect(next.parts.map(({ name, kind }) => [name, kind])).toEqual([
      ["Intro", "intro"],
      ["Verso 1", "verse"],
      ["Coro", "chorus"],
      ["Verso 2", "verse"],
      ["Final", "ending"],
    ]);
    expect(next.partsSource).toBe("hand");
  });

  it("una corta del medio sin letra es un interludio; una larga espera que le pongan nombre", () => {
    const parts = (middle: number) =>
      song(["Parte A", 4], ["Parte B", 8], ["Parte C", 8], ["Parte D", middle], ["Parte E", 8]);
    for (const [middle, name] of [
      [4, "Interludio"],
      [8, "Parte D"],
    ] as const) {
      const recording = parts(middle);
      const next = withPasted(recording, pasted, [null, 0, 1, null, 2]);
      expect(next.parts[3]?.name).toBe(name);
    }
  });

  it("a las que ya tienen nombre no se lo cambia", () => {
    const next = withPasted(named, pasted, [null, 0, 1, 2, 1]);
    expect(next.parts).toBe(named.parts);
    expect(next.partsSource).toBe("ear");
  });

  it("si las anuncia la voz, lo que dice igual queda con el mismo nombre en todos lados", () => {
    // Termina de decirlo justo antes del compás donde empieza la parte.
    const said = (...bars: number[]) =>
      bars.map((bar) => ({ start: bar * 2 - 1, end: bar * 2 - 0.2 }));
    const spoken = [
      { name: null, said: said(4) },
      { name: null, said: said(8, 16) },
      { name: null, said: said(12) },
    ];
    const announced: Recording = {
      ...unnamed,
      bars: 20,
      spoken,
      parts: partsByVoice(spoken, unnamed.tempo, { first: 0, bars: 20, pickup: 0 }),
      partsSource: "voice",
    };
    expect(announced.parts.map(({ name }) => name)).toEqual([
      "Intro",
      "Parte A",
      "Parte B",
      "Parte C",
      "Parte B",
    ]);
    const chosen = proposed(pasted, announced, NOBODY);
    const next = withPasted(announced, pasted, chosen);
    expect(next.parts.map(({ name }) => name)).toEqual([
      "Intro",
      "Verso 1",
      "Coro",
      "Verso 2",
      "Coro",
    ]);
    expect(next.partsSource).toBe("voice");
    expect(next.spoken.map(({ name }) => name)).toEqual(["Verso 1", "Coro", "Verso 2"]);
  });
});

describe("en qué compás va cada cosa", () => {
  const pasted = readPasted(TITLED);
  const filled = withPasted(named, pasted, proposed(pasted, named, NOBODY));

  it("reparte los renglones parejos en su parte", () => {
    expect(filled.lines.map(({ bar }) => bar)).toEqual([4, 8, 12, 16, 20, 24, 28, 32]);
    expect(wordsOf(filled, 2)).toEqual({
      lines: [
        { text: "Este es el coro", bar: 0 },
        { text: "que se repite", bar: 4 },
      ],
      chords: Array(8).fill(""),
    });
  });

  it("respeta las barras de los acordes", () => {
    expect(wordsOf(filled, 0)).toEqual({ lines: [], chords: ["D", "G A", "Bm", "G"] });
  });

  const intro = (text: string, bars: number) =>
    wordsOf(rewritten(song(["Intro", bars], ["Coro", 8]), 0, text), 0).chords;

  it("con barras da vueltas hasta llenar la parte", () => {
    expect(intro("D|G A|Bm|%", 8)).toEqual(["D", "G A", "Bm", "", "D", "G A", "Bm", ""]);
    expect(intro("| D | G |", 3)).toEqual(["D", "G", ""]);
    expect(intro("D | G | A | D | D", 3)).toEqual(["D", "G", "A"]);
  });

  it("sin barras los reparte", () => {
    expect(intro("D G Bm A", 8)).toEqual(["D", "", "G", "", "Bm", "", "A", ""]);
    expect(intro("D G Bm A x2", 8)).toEqual(["D", "G", "Bm", "A", "D", "G", "Bm", "A"]);
    expect(intro("D G Bm A (x2)", 4)).toEqual(["D G", "Bm A", "D G", "Bm A"]);
    expect(intro("RE  SOL\nLA", 3)).toEqual(["D", "G", "A"]);
  });

  it("vacía, no queda nada", () => {
    const empty = rewritten(filled, 1, "  \n");
    expect(wordsOf(empty, 1)).toEqual({ lines: [], chords: Array(8).fill("") });
    expect(empty.lines).toHaveLength(6);
  });

  it("lo que se escribe para corregir se vuelve a leer igual", () => {
    for (const notation of ["letters", "latin"] as const) {
      for (const [part] of filled.parts.entries()) {
        const own = wordsOf(filled, part);
        const again = wordsOf(rewritten(filled, part, written(own, notation)), part);
        expect(again).toEqual(own);
      }
    }
    expect(written(wordsOf(filled, 0), "latin")).toBe("Re | Sol La | Sim | Sol");
    expect(written(wordsOf(named, 1), "letters")).toBe("");
  });

  it("corregir un coro los corrige todos, y cada renglón queda en su compás", () => {
    const moved = timed(filled, 2, [1, 5]);
    const next = rewritten(moved, 4, "Este es el coro\nque se repetía");
    const chorus = [
      { text: "Este es el coro", bar: 1 },
      { text: "que se repetía", bar: 5 },
    ];
    expect(wordsOf(next, 2).lines).toEqual(chorus);
    expect(wordsOf(next, 4).lines).toEqual(chorus);
    expect(wordsOf(next, 1)).toEqual(wordsOf(moved, 1));
  });

  it("un coro distinto no se toca", () => {
    const apart = {
      ...filled,
      lines: filled.lines.map((line) => (line.bar === 32 ? { ...line, text: "Otro" } : line)),
    };
    const next = rewritten(apart, 2, "Cambiado");
    expect(wordsOf(next, 4).lines.map(({ text }) => text)).toEqual(["Este es el coro", "Otro"]);
  });
});

describe("acomodar los renglones escuchando", () => {
  const filled = rewritten(named, 2, "uno\ndos\ntres");

  it("cada uno va al compás más cercano, sin salirse de su parte", () => {
    // El coro va del compás 12 al 20: empieza en el segundo 24.
    expect(barOf(named, 2, 24)).toBe(0);
    expect(barOf(named, 2, 23.2)).toBe(0);
    expect(barOf(named, 2, 26.9)).toBe(1);
    expect(barOf(named, 2, 27.1)).toBe(2);
    expect(barOf(named, 2, 39.9)).toBe(7);
  });

  it("vale para los iguales que vienen después, y no para los de antes", () => {
    const first = timed(filled, 2, [0, 2, 6]);
    expect(wordsOf(first, 4).lines.map(({ bar }) => bar)).toEqual([0, 2, 6]);
    const last = timed(first, 4, [1, 3, 5]);
    expect(wordsOf(last, 2).lines.map(({ bar }) => bar)).toEqual([0, 2, 6]);
    expect(wordsOf(last, 4).lines.map(({ bar }) => bar)).toEqual([1, 3, 5]);
  });

  it("un renglón nunca va antes que el anterior", () => {
    expect(wordsOf(timed(filled, 2, [4]), 2).lines.map(({ bar }) => bar)).toEqual([4, 4, 5]);
  });
});
