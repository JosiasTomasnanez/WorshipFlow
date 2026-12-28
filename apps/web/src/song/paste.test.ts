import { describe, expect, it } from "vitest";
import { cleaned, isTitle } from "./paste";
import { laidOut, type Score } from "./score";
import { composed, mentioned } from "./sheet";

/** Una canción inventada, como vendría de cada lado. */
const SHEETS = {
  cifra: `Tom: G
Capotraste na 2ª casa

[Intro] G  D/F#  Em7  C9
        G  D/F#  Em7  C9

[Primeira Parte]

G                D/F#
Sube el barrilete rojo
Em7              C9
por encima de los techos
G              D/F#
nadie sabe quién lo tiene
Em7            C9
nadie corta su piolín

[Refrão]

C9         G
Vuela alto
D/F#       Em7
más arriba

[Solo] G  D/F#  Em7  C9

[Refrão]

C9         G
Vuela alto
D/F#       Em7
más arriba
`,
  lacuerda: `EL BARRILETE
Grupo de Prueba

INTRO: SOL RE MIm DO  (x2)

SOL               RE
Sube el barrilete rojo
MIm               DO
por encima de los techos
SOL               RE
nadie sabe quién lo tiene
MIm               DO
nadie corta su piolín

CORO:
DO         SOL
Vuela alto
RE         MIm
más arriba

e|---0---2---3---|
B|---1---3---0---|
G|---0---2---0---|

SOL               RE
Baja el barrilete verde
MIm               DO
cuando ya no queda viento

(CORO) x2
`,
  chordpro: `{title: El barrilete}
{artist: Grupo de Prueba}
{key: G}
{tempo: 78}
{time: 4/4}

{start_of_verse: Verso 1}
[G]Sube el barri[D/F#]lete rojo
[Em7]por encima [C]de los techos
{end_of_verse}

{start_of_chorus}
[C]Vuela [G]alto
[D]más a[Em]rriba
{end_of_chorus}

{comment: Puente}
[Am]Todo el [D]viento

{chorus}
`,
  onsong: `El barrilete
Grupo de Prueba
Key: G
Tempo: 78
Flow: V1 C V2 C B C C

Verse 1:
[G]Sube el barri[D/F#]lete rojo
[Em7]por encima [C]de los techos

Chorus:
[C]Vuela [G]alto
[D]más a[Em]rriba

Verse 2:
[G]Baja el barri[D/F#]lete verde
[Em7]cuando ya no [C]queda viento

Bridge:
[Am]Todo el [D]viento
`,
  pdf: `EL BARRILETE (G) 78 BPM
VERSO 1
G D/F#
Sube el barrilete rojo
Em7 C
por encima de los techos
CORO
C G
Vuela alto
D Em7
más arriba
PUENTE 2X
Am D
Todo el viento
CORO`,
  whatsapp: `*El barrilete*
_Tono G_

*Verso*
G / D/F# / Em7 / C
Sube el barrilete rojo
por encima de los techos

*Coro* (2 veces)
C - G - D - Em
Vuela alto
más arriba

*Final*
G`,
  grados: `Verso
Sol                     Re/Fa#
Sube el barrilete rojo
Mim7                 Do
por encima de los techos

Pre coro
Lam       Re4  Re
nadie corta su piolín

Coro 1
Do         Sol
Vuela alto

Estrofa 2 (igual)
Baja el barrilete verde
cuando ya no queda viento

Instrumental
| Sol | Re/Fa# | Mim7 | Do |

Coro 2
Do         Sol
Vuela alto`,
};

const read = (text: string) => {
  const parts = composed(text);
  const score: Score = {
    ...{ bpm: 75, beatsPerBar: 4, beatUnit: 4, style: "calm", band: ["piano"] },
    ...parts,
  };
  const laid = laidOut(score);
  const chords = (name: string) =>
    laid
      .find((piece) => piece.name === name)
      ?.rows.map(({ bars }) => bars.join(" "))
      .join(" / ");
  return { order: parts.order.map(({ piece }) => parts.pieces[piece]?.name), chords };
};
const labels = (text: string) =>
  cleaned(text).rows.map((row) => (isTitle(row) ? `${row.label} x${row.times}` : row));

describe("una hoja, como venga de cada lado", () => {
  it("con los nombres de las partes entre corchetes, y lo que se anota arriba", () => {
    const { order, chords } = read(SHEETS.cifra);
    expect(order).toEqual(["Intro", "Verso 1", "Refrão", "Solo", "Refrão"]);
    expect(chords("Verso 1")).toBe("G D/F# / Em7 C9 / G D/F# / Em7 C9");
    expect(mentioned(SHEETS.cifra)).toEqual({});
  });

  it("con acordes en mayúscula, tablatura y estrofas sin título", () => {
    const { order, chords } = read(SHEETS.lacuerda);
    expect(order).toEqual(["Intro", "Verso 1", "Coro", "Verso 2", "Coro", "Coro"]);
    expect(chords("Intro")).toBe("G D Em C G D Em C");
    expect(chords("Coro")).toBe("C G / D Em");
    expect(mentioned(SHEETS.lacuerda)).toEqual({
      ...{ title: "EL BARRILETE", credits: "Grupo de Prueba" },
    });
  });

  it("en ChordPro, con el coro que se repite sin escribirlo", () => {
    const { order, chords } = read(SHEETS.chordpro);
    expect(order).toEqual(["Verso 1", "Coro", "Puente", "Coro"]);
    expect(chords("Puente")).toBe("Am D");
    expect(mentioned(SHEETS.chordpro)).toEqual({
      ...{ title: "El barrilete", credits: "Grupo de Prueba", tempo: 78 },
      meter: { beatsPerBar: 4, beatUnit: 4 },
    });
  });

  it("con el orden anotado aparte", () => {
    const { order } = read(SHEETS.onsong);
    const chorus = "Chorus";
    expect(order).toEqual(["Verse 1", chorus, "Verse 2", chorus, "Bridge", chorus, chorus]);
    expect(mentioned(SHEETS.onsong)).toEqual({
      ...{ title: "El barrilete", credits: "Grupo de Prueba", tempo: 78 },
    });
  });

  it("de un PDF o de un chat, que juntan los acordes al principio", () => {
    const pdf = read(SHEETS.pdf);
    expect(pdf.order).toEqual(["Verso 1", "Coro", "Puente", "Puente", "Coro"]);
    expect(composed(SHEETS.pdf).pieces[0]?.rows.map(({ text }) => text)).toEqual([
      "[G]Sube el [D/F#]barrilete rojo",
      "[Em7]por encima [C]de los techos",
    ]);
    expect(mentioned(SHEETS.pdf)).toEqual({ title: "EL BARRILETE", tempo: 78 });
    const chat = read(SHEETS.whatsapp);
    expect(chat.order).toEqual(["Verso", "Coro", "Coro", "Final"]);
    // Un renglón de acordes para dos de letra.
    expect(chat.chords("Verso")).toBe("G D/F# / Em7 C");
    expect(mentioned(SHEETS.whatsapp)).toEqual({ title: "El barrilete" });
  });

  it("una estrofa que dice «igual» va con los acordes de la otra", () => {
    const { chords, order } = read(SHEETS.grados);
    expect(order).toEqual([
      ...["Verso", "Pre coro", "Coro 1", "Estrofa 2", "Instrumental", "Coro 2"],
    ]);
    expect(chords("Estrofa 2")).toBe(chords("Verso"));
    expect(chords("Instrumental")).toBe("G D/F# Em7 C");
  });

  it("con las estrofas numeradas, como en los himnarios", () => {
    const text =
      "G      D\n1. Sube el barrilete\n\nCoro\nC\nVuela alto\n\n2. Baja el barrilete\n\nCoro";
    expect(read(text).order).toEqual(["Verso 1", "Coro", "Verso 2", "Coro"]);
    expect(read(text).chords("Verso 2")).toBe("G D");
    // Un número suelto no es una estrofa.
    expect(labels("3 veces cayó\n\n7. Otra cosa")).toEqual(["3 veces cayó", "", "7. Otra cosa"]);
  });
});

describe("los títulos", () => {
  it("de todas las maneras de escribirlos", () => {
    for (const [text, label] of [
      ["CORO:", "Coro x1"],
      ["[Coro] (x2)", "Coro x2"],
      ["(CORO) x2", "Coro x2"],
      ["2x Coro", "Coro x2"],
      ["*Coro* (2 veces)", "Coro x2"],
      ["Coro (bis)", "Coro x2"],
      ["### Coro", "Coro x1"],
      ["🎵 Coro 🎵", "Coro x1"],
      ["----- Coro -----", "Coro x1"],
      ["Repetir coro", "Coro x1"],
      ["Puente (bajamos todos)", "Puente x1"],
      ["[Segunda Parte]", "Verso 2 x1"],
      ["1ra estrofa", "Estrofa 1 x1"],
      // Entre corchetes, o en mayúscula y con dos puntos, vale cualquier nombre.
      ["[Dedilhado]", "Dedilhado x1"],
      ["MINISTRACIÓN:", "Ministración x1"],
    ] as const) {
      expect(labels(text), text).toEqual([label]);
    }
  });

  it("con algo al lado", () => {
    expect(labels("INTRO PIANOS: C G C G")).toEqual(["Intro x1", "C G C G"]);
    expect(labels("Coro x2: G D")).toEqual(["Coro x2", "G D"]);
    expect(labels("Coro: Vuela alto")).toEqual(["Coro x1", "Vuela alto"]);
    expect(labels("Verso 1: [G]Sube [D]alto")).toEqual(["Verso 1 x1", "[G]Sube [D]alto"]);
  });

  it("lo que se canta no es un título, aunque empiece igual", () => {
    for (const text of ["PUENTE DE AMOR", "Final del camino", "A Dios", "TONO: G", "La La La"]) {
      expect(labels(text), text).toEqual([text]);
    }
  });

  it("«x2» solo, abajo de una parte, la repite entera", () => {
    expect(read("Coro\nC\nVuela alto\n(x2)\n\nVerso\nG\nSube").order).toEqual([
      ...["Coro", "Coro", "Verso"],
    ]);
  });
});

describe("los acordes", () => {
  it("separados con lo que sea", () => {
    expect(labels("G, D/F#, Em7, C (2x)")).toEqual(["G  D/F#  Em7  C x2"]);
    expect(labels("G → D → Em")).toEqual(["G   D   Em"]);
    expect(labels("(G  D  Em)")).toEqual([" G  D  Em"]);
    expect(labels("G|D|Em")).toEqual(["G | D | Em"]);
  });

  it("cada uno sigue arriba de su sílaba, aunque su nombre cambie de largo", () => {
    expect(labels("DO7+    SOL   RE7/4\nSube el barrilete rojo")).toEqual([
      ...["Domaj7  Sol   Re7(4)", "Sube el barrilete rojo"],
    ]);
    expect(labels("LAM  RE\nSube el")).toEqual(["La   Re", "Sube el"]);
  });

  it("entre paréntesis adentro de la letra", () => {
    expect(labels("(G)Sube el (D)barrilete\n(C)vuela (G)alto")).toEqual([
      ...["[G]Sube el [D]barrilete", "[C]vuela [G]alto"],
    ]);
    expect(labels("(SOL)Sube el (RE7/4)barrilete\n(Do)vuela (Sol)alto")).toEqual([
      ...["[Sol]Sube el [Re7(4)]barrilete", "[Do]vuela [Sol]alto"],
    ]);
  });

  it("si en la hoja los espacios significan algo, quedan donde estaban", () => {
    const text = "C D\nSube el barrilete rojo\nEm        G\nvuela alto otra vez";
    expect(labels(text)).toEqual(text.split("\n"));
  });
});

it("con cualquier cosa que peguen, termina enseguida", () => {
  const bits = [
    ...["Coro", "[", "]", "{", "}", "(", ")", "*", "_", "x2", "|", "-", "//", "G", "D/F#", "1."],
    ...[
      "La",
      "\n",
      "\n\n",
      " ",
      "   ",
      "\t",
      ":",
      "{soc}",
      "{c:",
      "e|--0--",
      "Flow:",
      "🎵",
      "ñandú",
    ],
  ];
  let seed = 7;
  const next = (most: number) => {
    seed = (seed * 48271) % 2147483647;
    return seed % most;
  };
  for (let turn = 0; turn < 400; turn++) {
    const text = Array.from({ length: next(60) }, () => bits[next(bits.length)]).join("");
    const { pieces, order } = composed(text);
    for (const { piece } of order) expect(pieces[piece], text).toBeDefined();
    mentioned(text);
  }
  for (const bit of [...bits, "* ", "[a", "- ", "(x", "0-"]) {
    const started = performance.now();
    composed(bit.repeat(3000));
    expect(performance.now() - started, bit).toBeLessThan(1500);
  }
});
