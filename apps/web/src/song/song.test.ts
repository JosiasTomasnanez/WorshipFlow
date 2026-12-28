import { describe, expect, it } from "vitest";
import { plain, spell, words } from "./chords";
import { demoSong } from "./demo";

describe("la canción de ejemplo", () => {
  const song = demoSong("full");
  const BEAT = 31_500;

  it("coincide con la que genera el motor", () => {
    expect(song.timeline.length).toBe((song.sections.at(-1)?.end as number) + BEAT * 4);
    expect(song.timeline.beats[5]).toEqual({ frame: 5 * BEAT, downbeat: false });
    expect(song.sections.map((section) => section.bars)).toEqual([4, 8, 8, 4, 8, 8, 8, 2]);
  });

  it("trae el dibujo de cada parte, con lo mismo por compás", () => {
    const perBar = song.sections.map(({ wave, bars }) => wave.length / bars);
    expect(new Set(perBar)).toEqual(new Set([16]));
    const all = song.sections.flatMap((section) => section.wave);
    expect(Math.max(...all)).toBe(100);
    expect(Math.min(...all)).toBeGreaterThanOrEqual(0);
  });
});

describe("los acordes", () => {
  it("se escriben con letras o con nombres", () => {
    expect(["D", "A7", "F#m7", "Bb", "A/C#"].map((chord) => spell(chord, "latin"))).toEqual([
      "Re",
      "La7",
      "Fa#m7",
      "Sib",
      "La/Do#",
    ]);
    expect(spell("F#m7", "letters")).toBe("F#m7");
  });

  it("no se despegan de su sílaba al cortar el renglón", () => {
    expect(words("[G]fui a Je[D]sús, a[A]")).toEqual([
      [{ chord: "G", text: "fui " }],
      [{ chord: null, text: "a " }],
      [
        { chord: null, text: "Je" },
        { chord: "D", text: "sús, " },
      ],
      [
        { chord: null, text: "a" },
        { chord: "A", text: "" },
      ],
    ]);
    expect(plain("[G]fui a Je[D]sús")).toBe("fui a Jesús");
  });

  it("los que van sueltos, o entre espacios, no se pierden", () => {
    expect(words("[G][D]luz  y[A] ")).toEqual([
      [
        { chord: "G", text: "" },
        { chord: "D", text: "luz " },
      ],
      [{ chord: null, text: " " }],
      [
        { chord: null, text: "y" },
        { chord: "A", text: " " },
      ],
    ]);
  });
});
