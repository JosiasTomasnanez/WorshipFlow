import { describe, expect, it } from "vitest";
import { LEAD, settle } from "../apps/web/src/voice/settle.ts";
import { cut, PHRASES, pack } from "./voice-words.mjs";

const RATE = 24_000;
const seconds = (length) => Math.round(length * RATE);
/** Una vocal: la vibración de la garganta, con su forma. */
const vowel = (length) =>
  Float32Array.from({ length: seconds(length) }, (_, n) => {
    const t = n / RATE;
    const fade = Math.min(1, t / 0.01, (length - t) / 0.01);
    return 0.2 * fade * (Math.sin(2 * Math.PI * 200 * t) + Math.sin(2 * Math.PI * 800 * t));
  });
const silence = (length) => new Float32Array(seconds(length));
/** Una «s»: ruido agudo y más bajo. */
const hiss = (length) =>
  Float32Array.from({ length: seconds(length) }, (_, n) => (n % 2 ? 0.02 : -0.02));
const join = (...parts) => {
  const all = new Float32Array(parts.reduce((sum, one) => sum + one.length, 0));
  let at = 0;
  for (const part of parts) {
    all.set(part, at);
    at += part.length;
  }
  return all;
};
const peak = (samples) => samples.reduce((most, one) => Math.max(most, Math.abs(one)), 0);

describe("las palabras de la voz guía", () => {
  it("cada una tiene su clave, y ninguna se repite", () => {
    const keys = PHRASES.map(({ key }) => key);
    expect(new Set(keys).size).toBe(keys.length);
    expect(keys).toEqual(expect.arrayContaining(["1", "12", "coro", "coro 2", "parte 12"]));
  });

  it("corta la palabra en el silencio que va antes de «tres», y no en los suyos", () => {
    const tail = [
      silence(0.09),
      vowel(0.25),
      silence(0.08),
      vowel(0.15),
      silence(0.05),
      vowel(0.2),
    ];
    const word = [vowel(0.2), silence(0.06), vowel(0.2)];
    const only = cut(join(silence(0.1), ...word, ...tail, silence(0.2)), RATE, 1);
    expect(only.length / RATE).toBeCloseTo(0.1 + 0.46 + 0.045, 1);
    expect(() => cut(join(vowel(0.5), silence(0.1)), RATE, 1)).toThrow("dónde termina");
  });

  it("la primera vocal queda justo en el golpe, haya lo que haya antes", () => {
    for (const before of [[], [hiss(0.12)], [silence(0.3), hiss(0.05)]]) {
      const word = settle(join(...before, vowel(0.3), silence(0.4)), RATE);
      const lead = seconds(LEAD);
      expect(peak(word.subarray(0, lead - seconds(0.02)))).toBeLessThan(0.15);
      expect(peak(word.subarray(lead, lead + seconds(0.03)))).toBeGreaterThan(0.15);
      expect(word.length / RATE).toBeLessThan(0.5);
    }
  });

  it("todas quedan a la misma fuerza, sin pasarse", () => {
    const loud = settle(join(vowel(0.3), silence(0.1)), RATE);
    const soft = settle(
      join(vowel(0.3), silence(0.1)).map((one) => one / 20),
      RATE,
    );
    expect(peak(soft)).toBeCloseTo(peak(loud), 2);
    expect(peak(loud)).toBeLessThan(0.9);
  });

  it("el archivo dice dónde está cada una", () => {
    const words = new Map([
      ["1", new Float32Array(100).fill(0.5)],
      ["coro", new Float32Array(50).fill(0.25)],
    ]);
    const file = pack(words, RATE, "hoy", (sound) => Buffer.from(sound.buffer));
    expect(file.toString("latin1", 0, 4)).toBe("WFV1");
    const size = file.readUInt32LE(4);
    const list = JSON.parse(file.subarray(8, 8 + size));
    expect(list).toMatchObject({ made: "hoy", rate: RATE, lead: seconds(LEAD) });
    const sound = new Float32Array(new Uint8Array(file.subarray(8 + size)).buffer);
    for (const [key, word] of words) {
      const [from, length] = list.words[key];
      expect(sound.slice(from, from + length)).toEqual(word);
    }
  });
});
