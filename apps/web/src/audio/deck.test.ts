/** Qué se está oyendo, según lo que cuente cada navegador. */
import { afterEach, expect, it, vi } from "vitest";
import { Deck } from "./deck";
import { allocate } from "./protocol";

afterEach(() => vi.restoreAllMocks());

const timeline = {
  sampleRate: 44_100,
  length: 44_100,
  sections: [{ start: 0, end: 44_100, bars: 1 }],
};
class Bare extends Deck {
  protected send() {}
  close() {}
}
const heard = (context: object) =>
  new Bare(context as AudioContext, timeline as never, allocate(1, 2)).heardTime();

/** Calcula de a 0,2 segundos, y tarda medio en salir por el parlante. */
const speaker = (wall: number) => {
  vi.spyOn(performance, "now").mockReturnValue(wall * 1000);
  const currentTime = Math.ceil(wall / 0.2) * 0.2;
  return { currentTime, baseLatency: 0.2, outputLatency: 0.5 };
};

it("va parejo aunque el sonido se calcule de a tandas", () => {
  for (let wall = 20; wall < 22; wall += 0.017) {
    // La marca es de hace un rato: hay que sumarle lo que pasó desde entonces.
    const stamp = { contextTime: wall - 0.5 - 0.03, performanceTime: (wall - 0.03) * 1000 };
    const context = { ...speaker(wall), getOutputTimestamp: () => stamp };
    expect(heard(context)).toBeCloseTo(wall - 0.5, 6);
  }
});

it("sin una marca que sirva, resta lo que tarda en salir", () => {
  const rough = 20.2 - 0.5;
  expect(heard(speaker(20.1))).toBeCloseTo(rough, 6);
  const useless = [
    {},
    { contextTime: 0, performanceTime: 0 },
    // No cuenta lo que tarda el parlante, que con Bluetooth es mucho.
    { contextTime: 20.1, performanceTime: 20_100 },
    // Quedó quieta desde que se pausó.
    { contextTime: 12, performanceTime: 12_400 - 5000 },
  ];
  for (const stamp of useless) {
    expect(heard({ ...speaker(20.1), getOutputTimestamp: () => stamp })).toBeCloseTo(rough, 6);
  }
});
