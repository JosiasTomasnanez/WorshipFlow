import { describe, expect, it } from "vitest";
import { demoSong, type Song } from "./demo";
import { dressed, firstDegree, numbered, type Reading } from "./reading";

const all = (chords: string, key: string) =>
  chords
    .split(" ")
    .map((chord) => numbered(chord, key))
    .join(" ");

describe("los acordes en números", () => {
  it("cada uno es el lugar que ocupa en el tono", () => {
    expect(all("D Em F#m G A Bm C#dim", "D")).toBe("1 2m 3m 4 5 6m 7dim");
    // Los que no son del tono.
    expect(all("C Eb Bb F G#", "D")).toBe("b7 b2 b6 b3 b5");
  });

  it("lo que sigue va arriba: «D7» no puede leerse diecisiete", () => {
    expect(all("D7 Bm7 Gadd9 Asus4 D/F# G6/9 F#m7b5/C", "D")).toBe(
      "1⁷ 6m⁷ 4add⁹ 5sus⁴ 1/3 4⁶/⁹ 3m⁷b⁵/b7",
    );
    expect(all("(D) [A/C#]", "D")).toBe("(1) [5/7]");
  });

  it("en un tono menor el uno es el del relativo mayor", () => {
    expect(all("Bm G D A", "Bm")).toBe("6m 4 1 5");
    expect(firstDegree("Bm")).toBe("D");
  });

  it("al cambiar el tono quedan igual, y sin saber el tono van con su nombre", () => {
    expect(all("Eb Fm Ab Bb/D", "Eb")).toBe(all("D Em G A/C#", "D"));
    expect(all("D Em % N.C.", "")).toBe("D Em % N.C.");
    expect(all("% N.C. -", "D")).toBe("% N.C. -");
    expect(firstDegree("")).toBeNull();
  });
});

describe("cómo lee cada uno la canción", () => {
  const both: Reading = { show: "both", numbers: false };
  const song: Song = demoSong("full");
  const verse = song.sections.findIndex(({ lines }) => lines.length > 0);
  const lines = (reading: Reading, notation: "letters" | "latin" = "letters") =>
    dressed(song, reading, notation).sections[verse]?.lines.map(({ text }) => text) ?? [];

  it("como siempre, es la misma canción", () => {
    expect(dressed(song, both, "latin")).toBe(song);
    // En números, pero sin saber el tono.
    const lost = { ...song, key: "" };
    expect(dressed(lost, { show: "both", numbers: true }, "letters")).toBe(lost);
  });

  it("solo la letra no tiene ningún acorde, y solo los acordes ninguna palabra", () => {
    const [line = ""] = lines(both);
    expect(line).toContain("[D]");
    expect(lines({ show: "lyrics", numbers: false }).join("")).not.toMatch(/[[\]]/);
    expect(lines({ show: "chords", numbers: false })[1]).toBe("D\u2003A");
    expect(lines({ show: "chords", numbers: false }, "latin")[1]).toBe("Re\u2003La");
    expect(lines({ show: "chords", numbers: true }, "latin")[1]).toBe("1\u20035");
  });

  it("los renglones y los compases no cambian de lugar, y uno sin acordes lo dice", () => {
    const section = { ...song.sections[verse], lines: [{ text: "Sin nada", bar: 3 }] };
    const other = { ...song, sections: [section] } as Song;
    const read = dressed(other, { show: "chords", numbers: false }, "letters");
    expect(read.sections[0]?.lines).toEqual([{ text: "—", bar: 3 }]);
    const [intro] = dressed(song, { show: "chords", numbers: true }, "letters").sections;
    expect(intro?.chords[1]).toBe("4 1");
  });
});
