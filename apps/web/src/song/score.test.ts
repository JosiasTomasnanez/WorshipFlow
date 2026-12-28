import { describe, expect, it } from "vitest";
import {
  closed,
  handy,
  keyIn,
  keyOf,
  type LaidRow,
  laidOut,
  lengthOf,
  longer,
  missing,
  type Piece,
  playersAt,
  quarters,
  readBar,
  type Score,
  shorter,
  strengthsOf,
  toBand,
  transposed,
  usualLength,
  withBar,
  wordsIn,
} from "./score";
import { composed } from "./sheet";

const FOUR = { beatsPerBar: 4, beatUnit: 4 };
const THREE = { beatsPerBar: 3, beatUnit: 4 };
const SIX = { beatsPerBar: 6, beatUnit: 8 };

/** A 72, cada compás dura tres segundos y un tercio, y un renglón entra en dos. */
const score = (text: string, news: Partial<Score> = {}): Score => ({
  ...{ bpm: 72, ...FOUR, style: "calm", band: ["drums", "piano"] },
  ...composed(text),
  ...news,
});
const bars = (one: Score, piece = 0) => laidOut(one)[piece]?.rows.map((row) => row.bars);
const texts = (one: Score, piece = 0) => laidOut(one)[piece]?.rows.map((row) => row.text);
const names = (one: Score) => one.order.map(({ piece }) => one.pieces[piece]?.name);

const SHEET = `Una canción inventada
Tempo: 72 bpm

[Intro] G D/F# Em7 C x2

[Verso 1]
G             D/F#
Caminamos por la orilla
Em7           C
con el sol que va saliendo

[Coro]
   C          G
Y cantamos todos juntos
   D         Em
otra vez a la mañana

[Verso 2]
Las gaviotas van pasando
y se escuchan desde lejos

[Coro x2]`;

describe("poner los acordes en sus compases", () => {
  it("un renglón dura lo que se tarda en cantarlo", () => {
    const line = "Verso\n[G]Caminamos por la orilla";
    expect(bars(score(line))).toEqual([["G", ""]]);
    expect(bars(score(line, { bpm: 130 }))).toEqual([["G", "", "", ""]]);
    expect(bars(score(line, { bpm: quarters(60, SIX), ...SIX }))).toEqual([["G", "", "", ""]]);
  });

  it("dos acordes van a la mitad, y cuatro de a dos por compás", () => {
    expect(bars(score(SHEET), 1)).toEqual([
      ["G", "D/F#"],
      ["Em7", "C"],
    ]);
    expect(bars(score("Verso\n[G]Uno [D]dos [Em]tres [C]cuatro"))).toEqual([["G D", "Em C"]]);
    expect(bars(score("Verso\n[G]Uno [D]dos", { bpm: 130 }))).toEqual([["G", "", "D", ""]]);
  });

  it("con tres, la letra dice cuáles van juntos", () => {
    expect(bars(score("Verso\n[G]Caminamos por la o[D]rilla de [C]acá"))).toEqual([["G", "D C"]]);
    expect(bars(score("Verso\n[G]Vamos [D]por la o[C]rilla que está más allá"))).toEqual([
      ["G D", "C"],
    ]);
    expect(bars(score("Verso\n[G]Vamos [D]por la o[C]rilla que está allá", { bpm: 130 }))).toEqual([
      ["G", "D", "C", ""],
    ]);
  });

  it("si casi todos los renglones traen muchos, duran más", () => {
    const row = "[G]Uno [D]dos [Em]tres [C]cuatro [G]cinco [D]seis";
    expect(bars(score(`Verso\n${row}\n${row}\n[G]Y uno solo`))).toEqual([
      ["G D", "Em", "C G", "D"],
      ["G D", "Em", "C G", "D"],
      ["G", "", "", ""],
    ]);
  });

  it("lo que no se canta va de a uno por compás, y se repite si lo dice", () => {
    expect(bars(score(SHEET))).toEqual([["G", "D/F#", "Em7", "C", "G", "D/F#", "Em7", "C"]]);
    expect(texts(score(SHEET))).toEqual(["[G] [D/F#] [Em7] [C] [G] [D/F#] [Em7] [C]"]);
  });

  it("o de a dos, si en lo que se canta van así", () => {
    const one = score("Intro: G D Em C G\nVerso\n[G]Uno [D]dos [Em]tres [C]cuatro");
    expect(bars(one)).toEqual([["G D", "Em C", "G"]]);
  });

  it("marcados con barras, van como están escritos", () => {
    const one = score("Puente\n| C | G | D  Em | % |\nCantamos esto\n\nFinal\n| G | % |");
    expect(bars(one)).toEqual([["C", "G", "D Em", ""]]);
    expect(bars(one, 1)).toEqual([["G", ""]]);
  });

  it("un renglón sin acordes sigue con el de antes", () => {
    expect(bars(score("Verso\n[G]Uno dos\ntres cuatro"))).toEqual([
      ["G", ""],
      ["", ""],
    ]);
  });

  it("se puede elegir cuánto duran los renglones, y no se pierde ningún acorde", () => {
    const one = score("Verso\n[G]Uno [D]dos\n[G]a [C]b [G]c [C]d [G]e [D]f");
    const each = (each: number) => ({
      ...one,
      pieces: one.pieces.map((piece): Piece => ({ ...piece, each })),
    });
    expect(bars(each(1))).toEqual([["G D"], ["G C G", "C G D"]]);
    expect(bars(each(4))).toEqual([
      ["G", "", "D", ""],
      ["G C", "G", "C G", "D"],
    ]);
  });
});

describe("una parte que vino sin acordes", () => {
  it("lleva los de la anterior de su clase, en el mismo lugar", () => {
    const one = score(SHEET);
    const [, , , second] = laidOut(one);
    expect(second).toMatchObject({ from: 1, silent: false, bars: 4 });
    expect(second?.rows).toEqual([
      { text: "[G]Las gaviotas van [D/F#]pasando", bars: ["G", "D/F#"] },
      { text: "[Em7]y se escuchan [C]desde lejos", bars: ["Em7", "C"] },
    ]);
  });

  it("si no hay ninguna como ella, avisa", () => {
    const [, bridge] = laidOut(score("Verso\n[G]Uno dos\n\nPuente\nTres cuatro"));
    expect(bridge).toMatchObject({ from: null, silent: true, bars: 2 });
  });

  it("aunque la letra tenga menos palabras que acordes", () => {
    const one = score("Verso 1\n[G]Uno [D]dos [Em]tres\n\nVerso 2\nCuatro");
    expect(texts(one, 1)).toEqual(["[G]Cuatro [D] [Em]"]);
  });
});

describe("con cuánta fuerza", () => {
  it("va creciendo, y en las tranquilas empieza de más abajo", () => {
    const one = score(SHEET);
    expect(strengthsOf(one)).toEqual([1, 1, 3, 2, 4, 4]);
    expect(strengthsOf({ ...one, style: "driving" })).toEqual([2, 2, 3, 3, 4, 4]);
  });

  it("vale lo que eligieron", () => {
    const one = score(SHEET);
    const order = one.order.map((turn, index) => (index === 2 ? { ...turn, strength: 1 } : turn));
    expect(strengthsOf({ ...one, order } as Score)).toEqual([1, 1, 1, 2, 4, 4]);
  });

  it("en lo más suave no tocan todos", () => {
    const one = score(SHEET);
    expect(playersAt(one, 1)).toEqual(["piano"]);
    expect(playersAt(one, 2)).toEqual(["drums", "piano"]);
    expect(playersAt({ ...one, style: "driving" }, 1)).toEqual(["drums", "piano"]);
  });

  it("ninguna parte queda tan suave que no toque nadie, salvo que la elijan así", () => {
    const one = score(SHEET, { band: ["drums", "bass"] });
    expect(strengthsOf(one)).toEqual([2, 2, 3, 2, 4, 4]);
    const order = one.order.map((turn, index) => (index === 0 ? { ...turn, strength: 1 } : turn));
    expect(strengthsOf({ ...one, order } as Score)).toEqual([1, 2, 3, 2, 4, 4]);
    expect(strengthsOf({ ...one, style: "driving", band: ["strings"] })[0]).toBe(3);
    expect(strengthsOf({ ...one, band: [] })[0]).toBe(1);
  });
});

describe("el tono", () => {
  const all = (...names: string[]) => [names.map((name) => [name, 4] as const)];

  it("sale de los acordes", () => {
    expect(keyOf(all("G", "D/F#", "Em7", "C"))).toBe("G");
    expect(keyOf(all("D", "A", "Bm", "G", "D"))).toBe("D");
    expect(keyOf(all("Bb", "Eb", "Bb", "F", "Gm", "Eb", "F", "Bb"))).toBe("Bb");
    expect(keyOf(all("F#m", "D", "A", "E"))).toBe("A");
  });

  it("es menor si vuelve siempre a ese acorde", () => {
    expect(keyOf(all("Am", "F", "C", "G", "Am", "Dm", "E", "Am"))).toBe("Am");
    expect(keyOf(all("Em", "C", "G", "D", "Em", "Am", "B7", "Em"))).toBe("Em");
  });

  it("importa más dónde empieza cada parte que en qué acorde quedó la última", () => {
    expect(keyIn(score(SHEET))).toBe("G");
  });

  it("sin acordes no hay ninguno", () => {
    expect(keyOf([])).toBe("");
    expect(keyIn(score("Verso\nUno dos"))).toBe("");
  });
});

describe("lo que toca la banda", () => {
  it("cada parte con sus acordes y lo que duran, sin repetir el que sigue igual", () => {
    const one = score("Verso\n[G]Uno dos\n[G]a [D]b [Em]c\n\nCoro\nTres\n[C]cuatro");
    expect(toBand(one)).toEqual({
      ...{ bpm: 72, beatsPerBar: 4, beatUnit: 4, style: "calm" },
      parts: [
        {
          strength: 1,
          chords: [
            ["G", 10],
            ["D", 2],
            ["Em", 4],
          ],
        },
        // El coro empieza con el acorde que venía sonando.
        {
          strength: 3,
          chords: [
            ["Em", 8],
            ["C", 8],
          ],
        },
      ],
    });
  });

  it("antes del primer acorde no toca nadie", () => {
    const [part] = toBand(score("Verso\nUno dos\n[G]tres cuatro")).parts;
    expect(part?.chords).toEqual([
      ["-", 8],
      ["G", 8],
    ]);
  });

  it("reparte bien el compás en 3/4 y en 6/8", () => {
    const text = "Intro: | G D | Em | C D G |";
    const lengths = (meter: typeof FOUR) =>
      toBand(score(text, meter)).parts[0]?.chords.map(([, beats]) => beats);
    expect(lengths(FOUR)).toEqual([2, 2, 4, 2, 1, 1]);
    expect(lengths(THREE)).toEqual([2, 1, 3, 1, 1, 1]);
    expect(lengths(SIX)).toEqual([3, 3, 6, 2, 2, 2]);
  });

  it("si no trae un final, termina en un acorde que queda sonando", () => {
    const one = closed(score(SHEET));
    expect(names(one).at(-1)).toBe("Final");
    expect(toBand(one).parts.at(-1)?.chords).toEqual([["G", 4]]);
    expect(closed(one)).toBe(one);
  });

  it("se sabe cuánto dura", () => {
    const { bars, all, seconds } = lengthOf(score(SHEET));
    expect(bars).toEqual([8, 4, 4, 4, 4, 4]);
    expect(all).toBe(28);
    expect(seconds).toBeCloseTo((28 * 240) / 72);
  });
});

describe("lo que se muestra al tocar", () => {
  it("la letra, cada renglón en su compás", () => {
    const [, verse] = laidOut(score(SHEET));
    expect(verse && wordsIn(verse)).toEqual({
      lines: [
        { text: "[G]Caminamos por [D/F#]la orilla", bar: 0 },
        { text: "[Em7]con el sol que [C]va saliendo", bar: 2 },
      ],
      chords: [],
    });
  });

  it("si nadie canta, los acordes de cada compás", () => {
    const [intro] = laidOut(score("Intro: | G | % | D Em |"));
    expect(intro && wordsIn(intro)).toEqual({ lines: [], chords: ["G", "", "D Em"] });
  });
});

describe("corregir un compás", () => {
  const row: LaidRow = {
    text: "Y[G] cantamos [D]todos jun[Em]tos",
    bars: ["G", "", "D Em", ""],
  };

  it("cambia también el acorde que está sobre la letra", () => {
    expect(withBar(row, 0, "C")).toEqual({
      text: "Y[C] cantamos [D]todos jun[Em]tos",
      bars: ["C", "", "D Em", ""],
    });
    expect(withBar(row, 2, "A").text).toBe("Y[G] cantamos [A]todos juntos");
    expect(withBar(row, 2, "").text).toBe("Y[G] cantamos todos juntos");
  });

  it("lo que se agrega va donde empieza una palabra", () => {
    expect(withBar(row, 1, "C").text).toBe("Y[G] [C]cantamos [D]todos jun[Em]tos");
    expect(withBar(row, 0, "G Bm").text).toBe("Y[G] [Bm]cantamos [D]todos jun[Em]tos");
    expect(withBar({ text: "Todos juntos otra vez", bars: ["", ""] }, 0, "G").text).toBe(
      "[G]Todos juntos otra vez",
    );
    expect(withBar({ text: "Todos juntos otra vez", bars: ["", ""] }, 0, "G D").text).toBe(
      "[G]Todos juntos [D]otra vez",
    );
    expect(withBar({ text: "Vez", bars: ["", ""] }, 0, "G D").text).toBe("[G]Vez [D]");
  });

  it("sin letra, el renglón son sus acordes", () => {
    expect(withBar({ text: "[G] [D]", bars: ["G", "D"] }, 1, "Em C")).toEqual({
      text: "[G] [Em] [C]",
      bars: ["G", "Em C"],
    });
  });

  it("un renglón puede durar un compás más o uno menos", () => {
    expect(longer(row).bars).toEqual(["G", "", "D Em", "", ""]);
    expect(shorter(row)).toEqual({ text: row.text, bars: ["G", "", "D Em"] });
    expect(shorter({ ...row, bars: ["G", "", "D Em"] })).toEqual({
      text: "Y[G] cantamos todos juntos",
      bars: ["G", ""],
    });
  });

  it("se escriben como salgan, y lo que no es un acorde no se acepta", () => {
    expect(readBar("sol re/fa#", FOUR)).toBe("G D/F#");
    expect(readBar("LAm, dm7", FOUR)).toBe("Am Dm7");
    expect(readBar(" % ", FOUR)).toBe("");
    expect(readBar("hola", FOUR)).toBe(null);
    expect(readBar("c d e f", THREE)).toBe(null);
  });
});

describe("el tempo y el tono", () => {
  it("en 6/8 el pie marca de a tres corcheas", () => {
    expect(quarters(60, SIX)).toBe(90);
    expect(quarters(72, THREE)).toBe(72);
  });

  it("el tono se escribe como lo dice todo el mundo", () => {
    expect(keyIn(score("Verso\n[Bb]Uno [Eb]dos [F]tres [Bb]cuatro"))).toBe("Bb");
  });
});

describe("lo que se elige para toda la canción", () => {
  it("cuánto dura cada renglón cambia lo que se canta, y no la intro", () => {
    const one = score(SHEET);
    expect(usualLength(one)).toBe(2);
    expect(lengthOf(one).bars).toEqual([8, 4, 4, 4, 4, 4]);
    expect(lengthOf({ ...one, each: 4 }).bars).toEqual([8, 8, 8, 8, 8, 8]);
  });

  it("si una parte tiene elegido el suyo, vale ese, también para la que toma sus acordes", () => {
    const one = score(SHEET);
    const pieces = one.pieces.map((piece, index) => (index === 1 ? { ...piece, each: 1 } : piece));
    expect(lengthOf({ ...one, each: 4, pieces }).bars).toEqual([8, 2, 8, 2, 8, 8]);
  });

  it("en otro tono cambian todos los acordes, también los acomodados a mano", () => {
    const one = score(SHEET);
    const [intro, verse, ...others] = one.pieces;
    const hand = { name: "Verso 1", rows: [{ text: "[G]Uno", bars: ["G D/F#", ""] }] };
    const next = transposed({ ...one, pieces: [intro as Piece, hand, ...others] }, "Bb");
    expect(verse?.name).toBe("Verso 1");
    expect(keyIn(next)).toBe("Bb");
    expect(next.pieces[1]?.rows).toEqual([{ text: "[Bb]Uno", bars: ["Bb F/A", ""] }]);
    expect(texts(next, 2)?.[0]).toBe("Y c[Eb]antamos tod[Bb]os juntos");
    expect(transposed(next, "G").pieces).toEqual(
      [intro, hand, ...others].map((piece) => ({
        ...piece,
        rows: piece?.rows.map(({ text, bars }) => ({ text, bars })),
      })),
    );
  });

  it("a mano quedan los acordes que usa y los de su tono", () => {
    expect(handy(score(SHEET), 8)).toEqual(["G", "C", "D/F#", "Em7", "D", "Em", "Am", "Bm"]);
    expect(handy(score("Verso\n[Em]Uno [C]dos [D]tres [Em]cuatro"), 6)).toEqual(
      expect.arrayContaining(["Em", "C", "D", "G", "Am", "Bm"]),
    );
    expect(handy(score("Verso\nUno y dos"), 4)).toEqual(["C", "G", "Am", "F"]);
  });
});

describe("si ya se la puede armar", () => {
  it("con los acordes, sí", () => {
    expect(missing(score(SHEET))).toBe("");
    expect(missing(score("Coro\n[G]Uno\n\nCoro 2\nDos"))).toBe("");
  });

  it("dice qué falta", () => {
    expect(missing(score("Verso 1\nUno\n\nVerso 2\nDos"))).toBe(
      "Faltan los acordes de Verso 1, Verso 2.",
    );
    expect(missing(score(""))).toBe("Agregá una parte para empezar.");
    expect(missing(score(SHEET, { bpm: 30, each: 8, order: Array(20).fill({ piece: 1 }) }))).toBe(
      "Dura más de un cuarto de hora. Fijate el tempo.",
    );
  });

  it("la que no se toca no molesta", () => {
    expect(missing(score("Verso\n[G]Uno\n\nPuente\nDos", { order: [{ piece: 0 }] }))).toBe("");
  });
});
