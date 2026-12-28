import { describe, expect, it } from "vitest";
import { type LaidPiece, laidOut, type Score } from "./score";
import { composed, mentioned, pieceText, reread } from "./sheet";

const score = (text: string): Score => ({
  ...{ bpm: 72, beatsPerBar: 4, beatUnit: 4, style: "calm", band: ["drums"] },
  ...composed(text),
});
const names = (one: Pick<Score, "pieces" | "order">) =>
  one.order.map(({ piece }) => one.pieces[piece]?.name);
const texts = (one: Score, piece = 0) => one.pieces[piece]?.rows.map((row) => row.text);
const plays = (text: string) => names(composed(text));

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

describe("separar la canción en partes", () => {
  it("cada parte se escribe una vez, y el orden dice cuántas se toca", () => {
    const one = score(SHEET);
    expect(one.pieces.map(({ name }) => name)).toEqual(["Intro", "Verso 1", "Coro", "Verso 2"]);
    expect(names(one)).toEqual(["Intro", "Verso 1", "Coro", "Verso 2", "Coro", "Coro"]);
  });

  it("sin títulos, lo que se repite es el coro", () => {
    const one = score(`G        D
La primera parte
Em       C
de la canción

Am     D
Esto se repite

La segunda parte
ya no trae acordes

Am     D
Esto se repite`);
    expect(names(one)).toEqual(["Verso 1", "Coro", "Verso 2", "Coro"]);
  });

  it("dos partes distintas con el mismo título van numeradas", () => {
    expect(names(score("Verso\n[G]Uno\n\nCoro\n[C]Dos\n\nVerso\n[G]Tres\n\nCoro"))).toEqual([
      ...["Verso 1", "Coro", "Verso 2", "Coro"],
    ]);
  });

  it("sin decir cuáles son los versos, son lo que no tiene título", () => {
    const text = `INTRO: G D Em C

G           D
Caminamos por la orilla
Em          C
con el sol que va saliendo

CORO:
C          G
Y cantamos todos juntos

G           D
Las gaviotas van pasando

CORO`;
    expect(plays(text)).toEqual(["Intro", "Verso 1", "Coro", "Verso 2", "Coro"]);
  });

  it("si dice cuáles son, un renglón vacío no separa nada", () => {
    const text = `Verso 1
[G]Caminamos por la [D]orilla

[Em]con el sol que va sa[C]liendo

Coro
[C]Y cantamos todos [G]juntos`;
    expect(plays(text)).toEqual(["Verso 1", "Coro"]);
    expect(texts(score(text))).toEqual([
      "[G]Caminamos por la [D]orilla",
      "[Em]con el sol que va sa[C]liendo",
    ]);
  });

  it("lo que se canta antes del primer título no se pierde", () => {
    const text = `G           D
Caminamos por la orilla
Em          C
con el sol que va saliendo

Coro
C          G
Y cantamos todos juntos

Verso 2
Las gaviotas van pasando`;
    expect(plays(text)).toEqual(["Verso", "Coro", "Verso 2"]);
  });

  it("lo que está escrito arriba de todo no se canta", () => {
    const verse = "G    D\nUno  dos\nC    G\nTres cuatro";
    for (const above of [
      "La orilla",
      "La orilla - Alguien",
      "LA ORILLA\nAlguien\nTono: G",
      "La orilla\nAutor: Alguien\nCapo 2",
    ]) {
      expect(plays(`${above}\n\nVerso\n${verse}`), above).toEqual(["Verso"]);
      expect(plays(`${above}\nVerso\n${verse}`), above).toEqual(["Verso"]);
      expect(plays(`${above}\n\n${verse}\n\n${verse}`), above).toEqual(["Coro", "Coro"]);
    }
    expect(texts(score(`La orilla\n${verse}`))).toEqual(["[G]Uno [D]dos", "[C]Tres [G]cuatro"]);
  });

  it("una letra sin acordes no pierde el primer renglón", () => {
    expect(texts(score("Uno dos tres\ncuatro cinco"))).toEqual(["Uno dos tres", "cuatro cinco"]);
    expect(texts(score("Uno dos tres\n\ncuatro cinco"))).toEqual(["Uno dos tres"]);
  });
});

describe("lo que se repite", () => {
  it("entre barras, tantas veces como barras", () => {
    expect(texts(score("Coro\n  C      G\n//Santo, santo//\nD\nY más"))).toEqual([
      ...["[C]Santo, [G]santo", "[C]Santo, [G]santo", "[D]Y más"],
    ]);
    expect(texts(score("Coro\nC\n///Santo///"))).toEqual(["[C]Santo", "[C]Santo", "[C]Santo"]);
  });

  it("entre barras, varios renglones juntos", () => {
    expect(texts(score("Coro\n  C\n//Santo, santo\nG\ndigno es//\nD\nY más"))).toEqual([
      ...["[C]Santo, santo", "[G]digno es", "[C]Santo, santo", "[G]digno es", "[D]Y más"],
    ]);
  });

  it("con «x2» o «bis» al final, ese renglón", () => {
    for (const mark of [" (x2)", " x2", " (2x)", " (bis)", " BIS"]) {
      expect(texts(score(`Coro\nC\nSanto, santo${mark}\nG\nY más`)), mark).toEqual([
        ...["[C]Santo, santo", "[C]Santo, santo", "[G]Y más"],
      ]);
    }
  });

  it("una barra que nunca se cierra no repite nada", () => {
    expect(texts(score("Coro\nC\n//Santo\n\nVerso\nG\nuno"))).toEqual(["[C]//Santo"]);
  });
});

describe("lo que dice la hoja además de la letra", () => {
  it("el tempo, el compás, el título y de quién es", () => {
    expect(mentioned(SHEET)).toEqual({
      ...{ title: "Una canción inventada", tempo: 72 },
    });
    expect(mentioned("Tono: G\nCompás: 6/8\nBPM 60")).toEqual({
      tempo: 60,
      meter: { beatsPerBar: 6, beatUnit: 8 },
    });
    expect(mentioned("{title: La orilla}\n{artist: Alguien}\n{time: 3/4}\n[G]Uno")).toEqual({
      ...{ title: "La orilla", credits: "Alguien", meter: { beatsPerBar: 3, beatUnit: 4 } },
    });
  });

  it("el título y de quién es, como los hayan escrito", () => {
    const verse = "Verso\nG    D\nUno  dos";
    const both = { title: "La orilla", credits: "Alguien" };
    expect(mentioned(`La orilla - Alguien\n\n${verse}`)).toEqual(both);
    expect(mentioned(`La orilla\nAlguien\nTono: G\n${verse}`)).toEqual(both);
    expect(mentioned(`Autor: Alguien\nLa orilla\n\n${verse}`)).toEqual(both);
    expect(mentioned("La orilla\nG    D\nUno  dos")).toEqual({ title: "La orilla" });
    expect(mentioned(verse)).toEqual({});
    expect(mentioned("G    D\nUno  dos\n\nC\nTres")).toEqual({});
  });
});

describe("corregir una parte como texto", () => {
  const laid = (one: Score, piece: number) => laidOut(one)[piece] as LaidPiece;

  it("se lee como en papel, y donde nadie canta con barras", () => {
    const one = score(SHEET);
    expect(pieceText(laid(one, 0), "latin")).toBe(
      "| Sol | Re/Fa# | Mim7 | Do | Sol | Re/Fa# | Mim7 | Do |",
    );
    expect(pieceText(laid(one, 1), "letters")).toBe(
      "G             D/F#\nCaminamos por la orilla\nEm7            C\ncon el sol que va saliendo",
    );
  });

  it("lo que no se tocó queda como estaba", () => {
    const one = score(SHEET);
    for (const notation of ["letters", "latin"] as const) {
      for (const [index, piece] of one.pieces.entries()) {
        const rows = reread(piece.rows, pieceText(laid(one, index), notation));
        expect(rows.map(({ text }) => text)).toEqual(laid(one, index).rows.map(({ text }) => text));
        expect(laidOut({ ...one, pieces: [{ name: piece.name, rows }] })[0]?.rows).toEqual(
          laid(one, index).rows,
        );
      }
    }
  });

  it("un renglón acomodado a mano sigue así aunque se corrija otro, o una letra", () => {
    const rows = [
      { text: "[G]Uno y [D]dos", bars: ["G", "", "", "D"] },
      { text: "[C]Tres y [G]cuatro", bars: ["C G"] },
    ];
    expect(reread(rows, "G     D\nUna y dos\nC      G\nTres y cuatro\nAm\nCinco")).toEqual([
      { text: "[G]Una y [D]dos", bars: ["G", "", "", "D"] },
      { text: "[C]Tres y [G]cuatro", bars: ["C G"] },
      { text: "[Am]Cinco", bars: undefined },
    ]);
  });
});
