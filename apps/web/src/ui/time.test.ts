import { describe, expect, it } from "vitest";
import { minutes } from "./time";

describe("cuánto dura", () => {
  it("se muestra como en un reproductor", () => {
    expect([0, 7, 60, 187.9].map(minutes)).toEqual(["0:00", "0:07", "1:00", "3:07"]);
  });

  it("no pierde un segundo por la cuenta de los compases", () => {
    const bar = 60 / 72 / 0.25 - 1e-9;
    expect(minutes(18 * bar)).toBe("1:00");
  });
});
