import { describe, expect, it } from "vitest";
import {
  agreed,
  barAt,
  bars,
  mainTempo,
  marked,
  metered,
  nudged,
  pulse,
  scaled,
  type Tempo,
  tapped,
  trim,
  turned,
} from "./grid";

const steady: Tempo = { start: 2, bpm: 120, beatsPerBar: 4, beatUnit: 4, bars: 10 };
const round = (list: readonly number[] | undefined) => list?.map((time) => Number(time.toFixed(6)));
const starts = (tempos: readonly Tempo[], first: number, count: number) =>
  round(bars(tempos, first, count).map((beats) => beats[0] as number));

describe("los compases de una grabación", () => {
  it("siguen el pulso, también antes del primero y después del último", () => {
    expect(round(bars([steady], 0, 1)[0])).toEqual([2, 2.5, 3, 3.5]);
    expect(starts([steady], -2, 4)).toEqual([-2, 0, 2, 4]);
    expect(starts([steady], 30, 1)).toEqual([62]);
  });

  it("cambian de pulso donde empieza otro tramo", () => {
    const slower: Tempo = { start: 6, bpm: 60, beatsPerBar: 3, beatUnit: 4, bars: 4 };
    expect(starts([{ ...steady, bars: 2 }, slower], 0, 4)).toEqual([2, 4, 6, 9]);
    // Un compás de dos golpes en el medio.
    const early = { ...slower, start: 5 };
    const all = bars([{ ...steady, bars: 2 }, early], 0, 3);
    expect(all.map((beats) => beats.length)).toEqual([4, 2, 3]);
    expect(starts([steady, early], -1, 4)).toEqual([0, 2, 4, 5]);
  });

  it("se cuentan en corcheas en un 6/8", () => {
    const [first] = bars([{ ...steady, bpm: 90, beatsPerBar: 6, beatUnit: 8 }], 0, 1);
    expect(first).toHaveLength(6);
    expect((first?.[1] as number) - (first?.[0] as number)).toBeCloseTo(1 / 3);
  });

  it("se van estirando si la canción frena de a poco", () => {
    const slowing: Tempo = { ...steady, bars: 4, endBpm: 60 };
    const all = bars([slowing], 0, 6).map((beats) => beats[0] as number);
    // Dura lo mismo que al tempo del medio, y después sigue al último.
    expect(all[4]).toBeCloseTo(2 + (16 * 60) / 90);
    expect((all[5] as number) - (all[4] as number)).toBeCloseTo(4);
    const lengths = all.slice(1).map((time, at) => time - (all[at] as number));
    expect(lengths).toEqual([...lengths].sort((a, b) => a - b));
  });

  it("se encuentran por el momento", () => {
    const slower: Tempo = { ...steady, start: 6, bpm: 60 };
    for (const tempos of [[steady], [{ ...steady, bars: 2 }, slower]]) {
      for (const [index, beats] of bars(tempos, -3, 200).entries()) {
        expect(barAt(tempos, beats[0] as number)).toBe(index - 3);
        expect(barAt(tempos, (beats.at(-1) as number) + 0.1)).toBe(index - 3);
      }
    }
  });
});

describe("qué compases se tocan", () => {
  it("los de la cuenta del comienzo y el silencio del final no", () => {
    // Dos compases de cuenta, y el último acorde se apaga apenas empezado el compás que sigue.
    expect(trim([steady], 6, 22.1)).toEqual({ first: 2, bars: 8, pickup: 0 });
    expect(trim([steady], 5.95, 22.4)).toEqual({ first: 2, bars: 9, pickup: 0 });
  });

  it("lo que entra al final de un compás es el envión del siguiente", () => {
    expect(trim([steady], 5.6, 22)).toEqual({ first: 2, bars: 8, pickup: 1 });
    expect(trim([steady], 5, 22)).toEqual({ first: 2, bars: 8, pickup: 2 });
    expect(trim([steady], 4.6, 22)).toEqual({ first: 1, bars: 9, pickup: 0 });
  });

  it("si la banda entra antes que el click, se cuenta para atrás", () => {
    expect(trim([steady], 0, 22)).toEqual({ first: -1, bars: 11, pickup: 0 });
    // Se grabó desde el tercer golpe: ese compás empieza antes que los archivos.
    expect(trim([{ ...steady, start: 1.5 }], 0, 22).first).toBe(-1);
  });
});

describe("corregir el tempo", () => {
  it("al doble y a la mitad, sin salirse de lo posible", () => {
    expect(starts(scaled([steady], 0.5), 0, 2)).toEqual([2, 6]);
    expect(starts(scaled([steady], 2), 0, 2)).toEqual([2, 3]);
    expect(scaled([{ ...steady, bpm: 200 }], 2)).toEqual([{ ...steady, bpm: 200 }]);
  });

  it("corriendo el uno, o todo un poquito", () => {
    expect(starts(turned([steady], 1), 0, 2)).toEqual([2.5, 4.5]);
    expect(starts(nudged([steady], -0.01), 0, 1)).toEqual([1.99]);
  });

  it("con otro compás el pulso es el mismo", () => {
    const [three] = metered([steady], 3, 4) as [Tempo];
    expect(three).toMatchObject({ bpm: 120, bars: 14 });
    const [six] = metered([steady], 6, 8) as [Tempo];
    expect(six.bpm).toBe(180);
    expect(pulse(six)).toBeCloseTo(120);
    // Dos pulsos por compás: el doble de compases.
    expect(six.bars).toBe(20);
    expect(metered([six], 4, 4)[0]).toMatchObject({ bpm: 120, bars: 10 });
  });

  it("se nombra el tramo más largo", () => {
    expect(mainTempo([steady, { ...steady, bpm: 60 }])?.bpm).toBe(60);
    expect(mainTempo([])).toBeUndefined();
  });
});

describe("marcar el tempo con el dedo", () => {
  /** Con el pulso irregular de una persona, siempre el mismo. */
  const taps = (bpm: number, count: number, start = 10) =>
    Array.from({ length: count }, (_, n) => start + (n * 60) / bpm + 0.03 * Math.sin(n * 7.3));

  it("encuentra el pulso entre golpes irregulares", () => {
    const found = tapped(taps(84, 16), steady);
    expect(found?.bpm).toBe(84);
    expect(found?.start).toBeCloseTo(10, 1);
    expect(tapped(taps(71.5, 24), steady)?.bpm).toBe(71.5);
  });

  it("en un 6/8 se marca de a tres corcheas", () => {
    const found = tapped(taps(60, 16), { ...steady, beatsPerBar: 6, beatUnit: 8 });
    expect(found && pulse(found)).toBeCloseTo(60);
  });

  it("sin ninguna canción abajo alcanza con cuatro golpes, y da un número redondo", () => {
    expect(marked(taps(72, 3))).toBeNull();
    expect(marked(taps(72, 12))).toBe(72);
    expect([marked(taps(9, 4)), marked(taps(900, 4))]).toEqual([30, 300]);
  });

  it("con pocos golpes, o sin pulso, no dice nada", () => {
    expect(tapped(taps(84, 5), steady)).toBeNull();
    expect(tapped(Array(12).fill(3), steady)).toBeNull();
  });
});

describe("marcar el tempo con el dedo", () => {
  const hand = (start: number, bpm: number): Tempo => ({ ...steady, start, bpm });
  /** Dónde queda el uno más cercano a lo que se marcó. */
  const one = (tempos: readonly Tempo[] | null, near: number) =>
    round(bars(tempos ?? [], barAt(tempos ?? [], near + 0.3), 1)[0])?.[0];

  it("si lo medido va a ese pulso, vale lo medido, con el uno donde lo marcaron", () => {
    expect(agreed(hand(2.05, 118.5), [steady])).toEqual([steady]);
    // Lo marcó en el tercer golpe: ahí va el uno.
    const moved = agreed(hand(2.95, 121), [steady]);
    expect(moved?.map(({ bpm }) => bpm)).toEqual([120]);
    expect(one(moved, 2.95)).toBe(3);
  });

  it("puede ir al doble o a la mitad", () => {
    const half = agreed(hand(4.04, 60.5), [steady]);
    expect(half?.map(pulse)).toEqual([60]);
    expect(one(half, 4.04)).toBe(4);
    const twice = agreed(hand(2.27, 238), [steady]);
    expect(twice?.map(pulse)).toEqual([240]);
    expect(one(twice, 2.27)).toBe(2.25);
  });

  it("si lo medido iba en los contratiempos, manda el dedo", () => {
    const moved = agreed(hand(2.24, 120), [steady]);
    expect(moved?.map(({ bpm }) => bpm)).toEqual([120]);
    expect(one(moved, 2.24)).toBeCloseTo(2.24);
  });

  it("si es otro pulso, no hay nada que aprovechar", () => {
    expect(agreed(hand(2, 90), [steady])).toBeNull();
    expect(agreed(hand(2, 90), [])).toBeNull();
  });

  it("mira el tramo donde se marcó", () => {
    const slower: Tempo = { ...steady, start: 22, bpm: 80 };
    expect(agreed(hand(30, 80), [steady, slower])?.map(({ bpm }) => bpm)).toEqual([120, 80]);
    expect(agreed(hand(4, 80), [steady, slower])).toBeNull();
  });
});
