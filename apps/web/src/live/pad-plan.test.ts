import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { NO_PAD, savedPadPlan, savePadPlan, soundOf } from "./pad-plan";

const saved = new Map<string, string>();
beforeEach(() => {
  saved.clear();
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => saved.get(key) ?? null,
    setItem: (key: string, value: string) => saved.set(key, value),
    removeItem: (key: string) => saved.delete(key),
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
});

const [one, other] = [{ id: "una" }, { id: "otra" }];

it("cada canción se acuerda del sonido que le eligieron", () => {
  savePadPlan(one, { ...NO_PAD, sound: "strings" });
  savePadPlan(other, { ...NO_PAD, sound: "choir" });
  expect(soundOf(savedPadPlan(one))).toBe("strings");
  expect(soundOf(savedPadPlan(other))).toBe("choir");
});

it("la que no tiene uno elegido va con el último, y prender el pad no se lo deja fijo", () => {
  expect(soundOf(savedPadPlan(one))).toBe("warm");
  savePadPlan(other, { ...NO_PAD, sound: "piano" });
  expect(soundOf(savedPadPlan(one))).toBe("piano");
  savePadPlan(one, { ...savedPadPlan(one), along: true });
  savePadPlan(other, { ...NO_PAD, sound: "deep" });
  expect(savedPadPlan(one)).toEqual({ along: true, after: false });
  expect(soundOf(savedPadPlan(one))).toBe("deep");
});

it("uno que esta versión no conoce no se usa", () => {
  saved.set("pad una", JSON.stringify({ along: true, sound: "theremin" }));
  saved.set("pad: sonido", JSON.stringify(7));
  expect(savedPadPlan(one)).toEqual({ along: true, after: false });
  expect(soundOf(savedPadPlan(one))).toBe("warm");
});
