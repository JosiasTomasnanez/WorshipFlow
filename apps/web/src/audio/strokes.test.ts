import { describe, expect, it } from "vitest";
import { energy, higher, LONGEST_STROKE, strokeIn } from "./strokes";

const RATE = 48_000;
/** Golpes de una nota que se apaga, cada uno en su momento y con su fuerza. */
const hits = (seconds: number, all: readonly [at: number, gain: number][], pitch = 1000) =>
  Float32Array.from({ length: seconds * RATE }, (_, n) =>
    all.reduce((sum, [at, gain]) => {
      const t = n / RATE - at;
      return t < 0 ? sum : sum + gain * Math.exp(-t * 60) * Math.sin(2 * Math.PI * pitch * t);
    }, 0),
  );
const stroke = (samples: Float32Array) => {
  const found = strokeIn(samples, RATE);
  if (!found) throw new Error("no encontró nada");
  return found;
};
const peak = (samples: Float32Array) =>
  samples.reduce((most, one) => Math.max(most, Math.abs(one)), 0);
const decibels = (one: Float32Array, other: Float32Array) =>
  10 * Math.log10(energy(one, RATE) / energy(other, RATE));

describe("un golpe propio", () => {
  it("empieza justo donde pega, aunque el archivo traiga silencio antes", () => {
    for (const before of [0, 0.4, 2.5]) {
      const found = stroke(hits(3, [[before, 0.5]]));
      const felt = found.findIndex((one) => Math.abs(one) > 0.2 * peak(found));
      expect(felt / RATE).toBeLessThan(0.003);
      expect(found[0]).toBe(0);
      expect(Math.abs(found.at(-1) as number)).toBe(0);
    }
  });

  it("de una grabación con muchos se queda con el primero", () => {
    const loop = hits(2, [
      [0.1, 0.5],
      [0.35, 0.5],
      [0.6, 0.5],
    ]);
    expect(stroke(loop).length).toBeLessThan(0.25 * RATE);
    expect(decibels(stroke(loop), stroke(hits(1, [[0, 0.5]])))).toBeCloseTo(0, 0);
  });

  it("no dura más de lo que entra en el motor", () => {
    const drone = Float32Array.from({ length: 3 * RATE }, (_, n) => 0.3 * Math.sin(n / 8));
    const found = stroke(drone);
    expect(found.length).toBeLessThanOrEqual(LONGEST_STROKE * RATE);
    expect(found.length).toBeGreaterThan(0.4 * RATE);
  });

  it("se oye igual de fuerte grabado bajo o alto, grave o agudo", () => {
    const usual = stroke(hits(1, [[0, 0.5]]));
    for (const gain of [0.02, 1]) {
      expect(decibels(stroke(hits(1, [[0, gain]])), usual)).toBeCloseTo(0, 0);
    }
    for (const pitch of [300, 3000]) {
      const other = stroke(hits(1, [[0, 0.5]], pitch));
      expect(Math.abs(decibels(other, usual))).toBeLessThan(1.5);
      expect(peak(other)).toBeLessThan(0.86);
    }
    // Un chasquido de un instante no llega, pero tampoco se pasa.
    const tick = Float32Array.from({ length: RATE }, (_, n) => (n > 500 && n < 510 ? 0.9 : 0));
    expect(peak(stroke(tick))).toBeLessThan(0.86);
  });

  it("de un archivo en silencio no sale nada", () => {
    expect(strokeIn(new Float32Array(RATE), RATE)).toBeNull();
    expect(strokeIn(new Float32Array(0), RATE)).toBeNull();
    expect(strokeIn(hits(1, [[0, 0.001]]), RATE)).toBeNull();
  });

  it("el primero del compás es el mismo, más agudo y más corto", () => {
    const beat = stroke(hits(1, [[0, 0.5]]));
    const first = higher(beat);
    expect(first.length / beat.length).toBeCloseTo(1 / 1.26, 2);
    const turns = (samples: Float32Array) =>
      samples.filter((one, at) => at > 0 && one > 0 && (samples[at - 1] as number) <= 0).length;
    expect(turns(first) / first.length / (turns(beat) / beat.length)).toBeCloseTo(1.26, 1);
  });
});
