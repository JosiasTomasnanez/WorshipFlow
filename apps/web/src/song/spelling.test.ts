import { isChord } from "@libretracks/chordNotation";
import { expect, it } from "vitest";
import { chordFrom } from "./lyrics";
import { usual } from "./spelling";

it("un acorde se entiende escrito de cualquier manera", () => {
  for (const [written, chord] of [
    ["C", "C"],
    ["SOL", "G"],
    ["SIbm", "Bbm"],
    ["FA#m7/DO#", "F#m7/C#"],
    ["LAM", "A"],
    ["(RE)", "D"],
    // Con séptima mayor, cada país a su modo.
    ["DO7+", "Cmaj7"],
    ["C7M", "Cmaj7"],
    ["CM7", "Cmaj7"],
    ["Cmaj7+", "Cmaj7"],
    ["C7M/E", "Cmaj7/E"],
    ["C7M(9)", "Cmaj7(9)"],
    ["C7M/9", "Cmaj7(9)"],
    ["Dm7M", "Dm(maj7)"],
    ["Dm7+", "Dm(maj7)"],
    // Después de la barra no siempre va un bajo.
    ["RE7/4", "D7(4)"],
    ["A7/4(9)", "A7(4)(9)"],
    ["Gsus4/7", "Gsus4(7)"],
    ["C6/9", "C6(9)"],
    ["LAm7/9", "Am7(9)"],
    ["Dm7/11", "Dm7(11)"],
    // El signo puede ir después del número.
    ["E7/9-", "E7(b9)"],
    ["E7(9-)", "E7(b9)"],
    ["E7-9", "E7(b9)"],
    ["Am7(5-)", "Am7(b5)"],
    ["Bm5-/7", "Bm7(b5)"],
    ["G7+5", "G7(#5)"],
    ["G5+", "G+"],
    ["Gaum", "G+"],
    ["C#o", "C#°"],
    ["Bo7", "B°7"],
    ["Fº", "F°"],
    ["Fdism", "F°"],
    // Estos ya estaban bien.
    ...["Bm7b5", "E7(#9)", "Dsus4", "A7sus4", "Fadd9", "Faug", "C-7", "G/B"].map((same) => [
      ...[same, same],
    ]),
  ]) {
    expect(chordFrom(written as string), written).toBe(chord);
    expect(isChord(chord as string), chord).toBe(true);
  }
});

it("lo que no es un acorde queda como estaba", () => {
  const words =
    "Go Do Ao Eco Dios Amor Mira Sion Fe Gol Ahora Bis Doy RESPIRA SOLO LAVAME MIsericordia x2 | %";
  for (const word of words.split(" ")) if (!isChord(word)) expect(usual(word), word).toBe(word);
  expect(chordFrom("Go")).toBeNull();
});
