import { describe, expect, it } from "vitest";
import { spokenAs } from "./names";

const KNOWN = new Set([
  ...["intro", "verso", "verso 1", "verso 2", "verso 10", "coro", "coro 1", "coro 2", "pre-coro"],
  ...["post-coro", "puente", "puente 2", "final", "estribillo", "interludio", "solo", "click"],
  ...["pad", "parte 1", "parte 12", "espontaneo", "tag"],
]);
const says = (name: string) => spokenAs(name, (word) => KNOWN.has(word));

describe("con qué palabra se anuncia cada parte", () => {
  it.each([
    ["Coro", "coro"],
    ["CORO", "coro"],
    ["Coro 2", "coro 2"],
    ["Coro2", "coro 2"],
    ["Coro dos", "coro 2"],
    ["Verso I", "verso 1"],
    ["Verso II", "verso 2"],
    ["Verso #2", "verso 2"],
    ["Verso - 2", "verso 2"],
    ["Verso 1b", "verso 1"],
    ["Verso 10", "verso 10"],
    ["Pre-coro", "pre-coro"],
    ["Precoro", "pre-coro"],
    ["Pre coro 2", "pre-coro"],
    ["Post-coro", "post-coro"],
    ["Poscoro", "post-coro"],
    ["Espontáneo", "espontaneo"],
    ["Último coro", "coro"],
    ["Puente (suave)", "puente"],
    ["Verse 2", "verso 2"],
    ["Pre-Chorus", "pre-coro"],
    ["Chorus", "coro"],
    ["Bridge 2", "puente 2"],
    ["Outro", "final"],
    ["Refrán", "estribillo"],
    ["Interlude", "interludio"],
    ["Solo de guitarra", "solo"],
    ["Click", "click"],
    ["Pad", "pad"],
    ["Click y pad", "pad"],
    ["Parte 12", "parte 12"],
  ])("«%s» es «%s»", (name, word) => {
    expect(says(name)).toBe(word);
  });

  it("cuántas veces va no es cuál es", () => {
    expect(["Coro x2", "Coro 2x", "Coro 2 veces", "Coro (x2)"].map(says)).toEqual(
      Array(4).fill("coro"),
    );
  });

  it("si no tiene ese número, dice el nombre solo", () => {
    expect(["Verso 7", "Verso 100", "Puente 9"].map(says)).toEqual(["verso", "verso", "puente"]);
  });

  it("lo que no conoce, o no dice nada, no lo inventa", () => {
    expect(["", "Vamp", "Parte A", "Parte 13", "Finalmente", "2"].map(says)).toEqual(
      Array(6).fill(null),
    );
  });
});
