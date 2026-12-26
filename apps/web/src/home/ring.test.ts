import { describe, expect, it } from "vitest";
import type { Played } from "./glance";
import { type Arc, ring } from "./ring";

const LOOK = { lines: 100, inner: 50 };
const part = (kind: Played["kind"], bars: number, wave: number[] = [50]): Played => ({
  kind,
  bars,
  wave,
});

/** Las rayitas de una parte: en qué ángulo está cada una, desde arriba y como el reloj, y hasta dónde llega. */
const strokes = ({ path }: Arc) =>
  path.split("M").flatMap((stroke) => {
    if (!stroke) return [];
    const [x = 0, y = 0] = (stroke.split("L")[1] ?? "").split(" ").map(Number);
    return [
      { angle: ((Math.atan2(y, x) * 180) / Math.PI + 90 + 360) % 360, far: Math.hypot(x, y) },
    ];
  });

describe("la canción en redondo", () => {
  it("arranca arriba, va como el reloj y cada parte ocupa lo que dura", () => {
    const arcs = ring([[part("verse", 8), part("chorus", 24)]], LOOK);
    expect(arcs.map(({ kind }) => kind)).toEqual(["verse", "chorus"]);
    const [verse = [], chorus = []] = arcs.map(strokes);
    expect([verse.length, chorus.length]).toEqual([25, 75]);
    const angles = [...verse, ...chorus].map(({ angle }) => angle);
    expect(angles).toEqual(angles.toSorted((a, b) => a - b));
    expect(verse.at(-1)?.angle).toBeLessThan(91);
    expect(chorus[0]?.angle).toBeGreaterThan(90);
  });

  it("lo fuerte llega más lejos, nada se sale del disco y el silencio deja una marca", () => {
    const [arc] = ring([[part("chorus", 4, [0, 100])]], { lines: 2, inner: 50 });
    const [quiet, loud] = arc ? strokes(arc) : [];
    expect(quiet?.far).toBeGreaterThan(52);
    expect(quiet?.far).toBeLessThan(56);
    expect(loud?.far).toBeCloseTo(97, 0);
  });

  it("con muchísimas partes sigue quedando lugar para todas", () => {
    const song = Array.from({ length: 30 }, () => part("verse", 1));
    const arcs = ring(
      Array.from({ length: 20 }, () => song),
      { lines: 232, inner: 57 },
    );
    expect(arcs).toHaveLength(600);
    const angles = arcs.flatMap(strokes).map(({ angle }) => angle);
    // Se redondean a una décima, y dos vecinas pueden quedar iguales: nunca al revés.
    for (const [index, angle] of angles.entries()) {
      expect(angle).toBeGreaterThan((angles[index - 1] ?? -1) - 0.1);
    }
  });

  it("entre canciones hay más aire que entre partes, y las que faltan no dejan un hueco", () => {
    const one = [part("verse", 4), part("chorus", 4)];
    const [first = [], second = [], third = []] = ring([one, [], one], LOOK).map(strokes);
    const between = (before: typeof first, after: typeof first) =>
      (after[0]?.angle ?? 0) - (before.at(-1)?.angle ?? 0);
    expect(between(second, third)).toBeGreaterThan(between(first, second) + 5);
    expect(ring([one, [], one], LOOK)).toEqual(ring([one, one], LOOK));
  });

  it("una parte sin dibujo se ve igual, y sin partes no hay nada", () => {
    expect(ring([[part("endless", 2, [])]], LOOK)[0]?.path).toContain("M");
    expect(ring([[], []], LOOK)).toEqual([]);
  });
});
