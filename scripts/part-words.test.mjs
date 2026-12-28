import { describe, expect, it } from "vitest";
import { cutter, phrasesIn, waysOf } from "./part-words.mjs";

/** Las letras sueltas, y dos pedacitos que las juntan. */
const pieces = [
  ..." abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789.,-",
  " C",
  "or",
];
const cut = cutter(pieces.map((piece) => Buffer.from(piece)));
const text = (way) => way.map((piece) => pieces[piece]).join("");
const saying = (language, part) => {
  const phrase = phrasesIn(language).find((one) => one.part === part);
  return waysOf(language, phrase, (one) => one);
};

describe("lo que puede decir una voz guía", () => {
  it("se corta en los pedacitos más grandes que se conozcan", () => {
    expect(cut(" Coro 2").map((piece) => pieces[piece])).toEqual([" C", "or", "o", " ", "2"]);
    expect(text(cut(" Pre-coro."))).toBe(" Pre-coro.");
  });

  it("las partes se llaman igual en los dos idiomas, y no se repiten", () => {
    const [spanish, english] = ["es", "en"].map((language) =>
      phrasesIn(language).flatMap(({ part }) => part ?? []),
    );
    for (const all of [spanish, english]) expect(new Set(all).size).toBe(all.length);
    for (const part of ["Intro", "Verso 1", "Pre-coro", "Coro", "Coro 2", "Puente", "Final"]) {
      expect(spanish).toContain(part);
      expect(english).toContain(part);
    }
  });

  it("«dos, tres, cuatro» es la cuenta atrás del coro, y el número atrás del verso", () => {
    expect(saying("es", "Coro")).toContain(" Coro, 2, 3, 4");
    expect(saying("es", "Coro 2")).not.toContain(" Coro 2, 3, 4");
    expect(saying("es", "Verso")).not.toContain(" Verso, 2, 3, 4");
    expect(saying("es", "Verso 2")).toContain(" Verso 2, 3, 4");
    expect(saying("en", "Verso 1")).toContain(" Verse one, 3, 4");
  });

  it("lo que no es una parte no lleva cuenta", () => {
    const softly = phrasesIn("en").find(({ says }) => says[0] === "Softly");
    expect(softly.part).toBeNull();
    expect(waysOf("en", softly, (one) => one)).toEqual([" Softly.", " Softly", " softly"]);
  });
});
