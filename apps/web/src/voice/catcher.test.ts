import { describe, expect, it } from "vitest";
import { Catcher, type Caught, loudness } from "./catcher";

const RATE = 16_000;
const seconds = (length: number) => Math.round(length * RATE);
/** Una voz: la vibración de la garganta, con su forma. */
const voice = (length: number, level = 0.1) =>
  Float32Array.from({ length: seconds(length) }, (_, n) => {
    const t = n / RATE;
    return level * Math.sin(2 * Math.PI * 200 * t) * Math.min(1, t / 0.01, (length - t) / 0.01);
  });
const silence = (length: number) => new Float32Array(seconds(length));

/** Le hace oír todo eso de a pedazos, como llega del micrófono. Devuelve lo que fue atrapando. */
function hear(noise: number, ...sounds: Float32Array[]): Caught[] {
  const catcher = new Catcher(RATE);
  const all = sounds.flatMap((sound) => [...sound]);
  // Un ruido parejo, siempre el mismo.
  let seed = 1;
  const heard = Float32Array.from(all, (one) => {
    seed = (seed * 16_807) % 2_147_483_647;
    return one + 2 * noise * (seed / 2_147_483_647 - 0.5);
  });
  const caught: Caught[] = [];
  for (let at = 0; at < heard.length; at += 300) {
    const one = catcher.hear(heard.subarray(at, at + 300));
    if (one) caught.push(one);
  }
  return caught;
}
const lengths = (caught: readonly Caught[]) =>
  caught.map((one) => ("said" in one ? Math.round((one.said.length / RATE) * 10) / 10 : "larga"));

describe("separar lo que se dice al micrófono", () => {
  it("cada palabra es una sola, aunque tenga un silencio en el medio", () => {
    const word = [voice(0.2), silence(0.15), voice(0.25)];
    const caught = hear(0.001, silence(1), ...word, silence(1), voice(0.3), silence(0.8));
    // Con lo que se guarda de antes y de después, para no comerse una «f» o una «s».
    expect(lengths(caught)).toEqual([1, 0.7]);
    expect(caught.every((one) => "said" in one && !one.noisy)).toBe(true);
  });

  it("con ruido de fondo la encuentra igual, y si es mucho lo dice", () => {
    for (const [noise, noisy] of [
      [0.012, false],
      [0.035, true],
    ] as const) {
      const caught = hear(noise, silence(1.5), voice(0.4, 0.15), silence(1));
      expect(caught, `${noise}`).toMatchObject([{ noisy }]);
    }
  });

  it("un golpe no es una palabra, y una charla tampoco", () => {
    expect(hear(0.001, silence(1), voice(0.04, 0.5), silence(1))).toEqual([]);
    expect(lengths(hear(0.001, silence(1), voice(3.5), silence(1)))[0]).toBe("larga");
  });

  it("sin nadie hablando no atrapa nada, y sabe cuándo alguien habla", () => {
    expect(hear(0.01, silence(6))).toEqual([]);
    const catcher = new Catcher(RATE);
    catcher.hear(silence(1));
    expect(catcher.hearing).toBe(false);
    catcher.hear(voice(0.3));
    expect(catcher.hearing).toBe(true);
  });

  it("el medidor va de nada a todo", () => {
    expect(loudness(silence(0.05), RATE)).toBe(0);
    expect(loudness(voice(0.05, 1), RATE)).toBeGreaterThan(0.9);
    expect(loudness(voice(0.05, 0.05), RATE)).toBeCloseTo(0.5, 0);
  });
});
