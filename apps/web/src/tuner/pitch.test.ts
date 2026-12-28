import { describe, expect, it } from "vitest";
import { heightOf, Listener, pitchOf } from "./pitch";
import { nameOf, towards } from "./strings";

const RATE = 48_000;
const hertzOf = (height: number) => 440 * 2 ** ((height - 69) / 12);

/** Una cuerda pulsada: la nota, y arriba las que siempre suenan con ella. En un celu, lo grave casi no llega. */
function plucked(height: number, seconds: number, { bass = 1, noise = 0.002, loud = 0.1 } = {}) {
  const hertz = hertzOf(height);
  let seed = 7;
  return Float32Array.from({ length: seconds * RATE }, (_, at) => {
    const time = at / RATE;
    seed = (seed * 16_807) % 2_147_483_647;
    const sound = [bass, 0.8, 0.5, 0.35, 0.2].reduce(
      (sum, much, index) =>
        sum +
        much *
          Math.exp(-time * (0.6 + 0.5 * index)) *
          Math.sin(2 * Math.PI * hertz * (index + 1) * time + index),
      0,
    );
    return loud * sound + noise * (seed / 1_073_741_824 - 1);
  });
}

/** Lo que dice al final de haberla oído, en pedacitos como los que da el micrófono. */
function heard(sound: Float32Array) {
  const ear = new Listener(RATE);
  let last: number | null | undefined;
  for (let at = 0; at < sound.length; at += 128) {
    last = ear.hear(sound.subarray(at, at + 128)) ?? last;
  }
  return last;
}

describe("el afinador", () => {
  it("dice cuánto le falta a cada cuerda, con menos error del que se oye", () => {
    for (const string of [28, 33, 38, 43, 40, 45, 50, 55, 59, 64]) {
      for (const cents of [-31, -8, 0, 4, 22]) {
        const height = heard(plucked(string + cents / 100, 0.6)) as number;
        const reading = towards(height, "any");
        expect(reading.key, `${string} ${cents}`).toBe(string);
        expect(Math.abs(reading.cents - cents), `${string} ${cents}`).toBeLessThanOrEqual(2);
      }
    }
  });

  it("también si el micrófono casi no oye lo grave, o la tocan despacio", () => {
    expect(heard(plucked(40, 0.6, { bass: 0.05 }))).toBeCloseTo(40, 1);
    expect(heard(plucked(45, 0.6, { loud: 0.01, noise: 0.0005 }))).toBeCloseTo(45, 1);
  });

  it("con un ruido o en silencio no inventa una nota", () => {
    expect(heard(plucked(40, 0.6, { loud: 0, noise: 0.05 })) ?? null).toBeNull();
    expect(heard(new Float32Array(RATE)) ?? null).toBeNull();
    expect(pitchOf(new Float32Array(10), RATE)).toBeNull();
  });

  it("la lleva a la cuerda más cercana, aunque esté muy floja", () => {
    // Una sexta casi dos semitonos abajo sigue siendo la sexta.
    expect(towards(38.4, "guitar")).toEqual({ key: 40, cents: -160 });
    expect(towards(38.4, "any")).toEqual({ key: 38, cents: 40 });
    expect(towards(heightOf(55), "bass")).toEqual({ key: 33, cents: 0 });
    expect([40, 45, 50, 55, 59, 64].map(nameOf).join("")).toBe("EADGBE");
  });
});
