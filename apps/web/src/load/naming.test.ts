import { describe, expect, it } from "vitest";
import type { Spoken } from "../song/suggest";
import { firstWords } from "./naming";

describe("lo que se escucha de cada anuncio", () => {
  const spoken: Spoken[] = [
    {
      name: null,
      said: [
        { start: 6, end: 8 },
        { start: 22, end: 24 },
      ],
    },
    { name: null, said: [{ start: 14, end: 15 }] },
  ];

  it("es el nombre, sin la cuenta que lo sigue", () => {
    const phrases = [
      { start: 6, end: 6.6, group: 0 },
      { start: 7, end: 8, group: 1 },
      { start: 14.01, end: 15.4, group: 2 },
    ];
    expect(firstWords(spoken, { phrases })).toEqual([
      [
        [6, 6.6],
        [22, 24],
      ],
      [[14, 15]],
    ]);
  });

  it("si no se la pudo separar, va todo junto", () => {
    expect(firstWords(spoken, null)[1]).toEqual([[14, 15]]);
  });
});
