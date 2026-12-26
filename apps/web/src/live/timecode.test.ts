import { beforeEach, expect, it, vi } from "vitest";
import { codeChannel, codeChannels, codeFor, hourText, saveCode, savedCode } from "./timecode";

const memory = new Map<string, string>();
vi.stubGlobal("localStorage", {
  getItem: (key: string) => memory.get(key) ?? null,
  setItem: (key: string, value: string) => memory.set(key, value),
  removeItem: (key: string) => memory.delete(key),
});
beforeEach(() => memory.clear());

it("viene apagado, y propone el último canal", () => {
  expect(savedCode(8)).toEqual({ on: false, channel: 7, pace: "30", loud: "middle" });
  expect(codeChannel(8)).toBeNull();
  expect(codeFor(8, 1)).toBeNull();
});

it("prendido, dice a qué hora empieza cada canción", () => {
  saveCode({ on: true, channel: 5, pace: "25", loud: "low" });
  expect(codeFor(8, 2)).toEqual({ channel: 5, pace: "25", gain: 0.1, hour: 2 });
  // La 24 del repertorio es la medianoche.
  expect(codeFor(8, 24)?.hour).toBe(0);
  // Al ensayar no hay hora, y las luces no se mueven.
  expect(codeFor(8, undefined)).toBeNull();
  expect(hourText(3)).toBe("03:00:00:00");
});

it("con otra consola, más chica, no se va a otro canal: podría ser el de los parlantes", () => {
  saveCode({ on: true, channel: 7, pace: "30", loud: "high" });
  expect(codeChannel(16)).toBe(7);
  expect([codeChannel(4), codeFor(4, 1)]).toEqual([null, null]);
  expect([codeChannel(2), codeFor(2, 1)]).toEqual([null, null]);
});

it("los del click y la voz guía no se pueden elegir", () => {
  expect(codeChannels(4)).toEqual([2, 3]);
  expect(codeChannels(2)).toEqual([]);
  saveCode({ on: true, channel: 0, pace: "30", loud: "high" });
  expect(codeChannel(8)).toBeNull();
});

it("lo guardado que no se entiende queda como siempre", () => {
  for (const wrong of ["7", null, [], { on: "sí", channel: "3", pace: 30, loud: 1 }]) {
    memory.set("código de tiempo", JSON.stringify(wrong));
    expect(savedCode(8)).toEqual({ on: false, channel: 7, pace: "30", loud: "middle" });
  }
});
