import { expect, it } from "vitest";
import { tonic } from "./pad";

it("el pad entiende cualquier tono", () => {
  expect(["C", "D", "F#m", "Gb", "Bb", "Cb"].map(tonic)).toEqual([0, 2, 6, 6, 10, 11]);
});
