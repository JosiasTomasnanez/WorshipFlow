import { describe, expect, it, vi } from "vitest";
import { nearest, ROOT, zonesOf } from "./pad-bank";
import { IMITATIONS, type Imitation } from "./pad-sounds";
import { APART, LENGTH, LOWEST, RATE, texture } from "./pad-texture";

vi.mock("./pad.worker?worker", () => ({ default: class {} }));

const all = Object.entries(IMITATIONS) as [string, Imitation][];
const strength = (side: Float32Array) =>
  Math.sqrt(side.reduce((sum, x) => sum + x * x, 0) / side.length);

/** Cuánto hay justo en esa frecuencia. */
function at(side: Float32Array, frequency: number): number {
  let [real, imaginary] = [0, 0];
  side.forEach((x, n) => {
    const angle = (2 * Math.PI * frequency * n) / RATE;
    real += x * Math.cos(angle);
    imaginary += x * Math.sin(angle);
  });
  return (2 * Math.hypot(real, imaginary)) / side.length;
}

describe("las notas de los pads", () => {
  it.each(all)("%s: da la vuelta sin chasquido, y parejo de los dos lados", (_, { grain }) => {
    const [left, right] = texture(grain, 3);
    for (const side of [left, right]) {
      expect(side).toHaveLength(LENGTH);
      let steepest = 0;
      for (let n = 1; n < LENGTH; n++) {
        steepest = Math.max(steepest, Math.abs((side[n] as number) - (side[n - 1] as number)));
      }
      const seam = Math.abs((side[0] as number) - (side[LENGTH - 1] as number));
      expect(seam).toBeLessThanOrEqual(steepest);
      expect(strength(side)).toBeCloseTo(0.25, 1);
    }
    const product = left.reduce((sum, x, n) => sum + x * (right[n] as number), 0) / LENGTH;
    const alike = product / strength(left) / strength(right);
    // Ancho, pero sin que se pierda si sale por un solo parlante.
    expect(alike).toBeGreaterThan(0.2);
    expect(alike).toBeLessThan(0.7);
  });

  it("está afinada", () => {
    const zone = 4;
    const pitch = 440 * 2 ** ((LOWEST + zone * APART - 69) / 12);
    // Un sonido casi quieto: toda la nota está ahí, y a medio semitono no hay nada.
    const [left] = texture({ timbre: "glass", spread: 0.1, steady: 1 }, zone);
    const heard = Math.round((pitch * LENGTH) / RATE) * (RATE / LENGTH);
    expect(at(left, heard)).toBeGreaterThan(0.15);
    expect(at(left, pitch * 2 ** (0.5 / 12))).toBeLessThan(0.01);
  });

  it("se pasa a la velocidad que da la nota justa, y nunca muy lejos de la armada", () => {
    for (let note = 36; note <= 87; note++) {
      const { zone, pace } = nearest(note);
      expect(LOWEST + zone * APART + 12 * Math.log2(pace)).toBeCloseTo(note, 6);
      expect(Math.abs(Math.log2(pace))).toBeLessThanOrEqual(3 / 12 + 1e-9);
    }
  });

  it.each(all)("%s: están todas las que hacen falta en los doce tonos", (_, recipe) => {
    const zones = zonesOf(recipe);
    for (let key = 0; key < 12; key++) {
      for (const [semitones] of recipe.voices) {
        expect(zones).toContain(nearest(ROOT + key + semitones).zone);
      }
    }
  });
});
