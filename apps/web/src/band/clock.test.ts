import { describe, expect, it } from "vitest";
import { SharedClock } from "./clock";

/** Siempre los mismos números, para que la prueba dé siempre igual. */
function dice(seed: number) {
  let state = seed;
  return () => {
    state = (state * 1_103_515_245 + 12_345) % 2 ** 31;
    return state / 2 ** 31;
  };
}

interface Wifi {
  /** Lo que tarda cualquier mensaje, lo que se suma en promedio, y cada cuánto alguno espera mucho más. */
  base: number;
  mean: number;
  spikes: number;
  loss: number;
}

/** Lo más que se equivoca durante un ensayo de diez minutos, preguntando una vez por segundo. */
function worst(
  wifi: Wifi,
  { ahead, drift = 0, seed = 7 }: { ahead: number; drift?: number; seed?: number },
) {
  const next = dice(seed);
  const travel = () =>
    wifi.base - Math.log(1 - next()) * wifi.mean + (next() < wifi.spikes ? 60 + next() * 180 : 0);
  const clock = new SharedClock();
  let error = 0;
  for (let second = 0; second < 600; second++) {
    const sent = second * 1000;
    const real = (here: number) => here + ahead + here * drift;
    const arrived = sent + travel();
    const back = arrived + travel();
    if (next() < wifi.loss) continue;
    clock.add({ sent, back, there: real(arrived) });
    if (clock.readings >= 8) {
      error = Math.max(error, Math.abs((clock.ahead as number) - (real(back) - back)));
    }
  }
  return error;
}

describe("el reloj compartido", () => {
  it("sin ninguna respuesta no se sabe la hora", () => {
    expect(new SharedClock().ahead).toBeNull();
  });

  it("con una sola, la hora se leyó a mitad de camino", () => {
    const clock = new SharedClock();
    clock.add({ sent: 100, back: 120, there: 5000 });
    expect(clock.ahead).toBe(4890);
    expect(clock.doubt).toBe(10);
  });

  it("junta la ida más rápida de una con la vuelta más rápida de otra", () => {
    const clock = new SharedClock();
    // El de allá está 1000 adelantado. En la primera se demora la vuelta, y en la segunda la ida.
    clock.add({ sent: 0, back: 82, there: 1002 });
    clock.add({ sent: 1000, back: 1082, there: 2080 });
    expect(clock.ahead).toBe(1000);
    expect(clock.doubt).toBe(2);
  });

  it("en un wifi común se equivoca menos de lo que dura un cuadro de pantalla", () => {
    const usual = { base: 2, mean: 6, spikes: 0.05, loss: 0.02 };
    for (const seed of [1, 2, 3, 4, 5]) {
      expect(worst(usual, { ahead: 123_456, seed })).toBeLessThan(3);
    }
  });

  it("cargado y con mensajes perdidos, también", () => {
    const loaded = { base: 5, mean: 35, spikes: 0.15, loss: 0.1 };
    for (const seed of [1, 2, 3, 4, 5]) {
      expect(worst(loaded, { ahead: -98_765, seed })).toBeLessThan(12);
    }
  });

  it("si los relojes no andan a la misma velocidad, lo acompaña", () => {
    const usual = { base: 2, mean: 6, spikes: 0.05, loss: 0 };
    // Cien millonésimas es mucho para un celular: en diez minutos son 60 milisegundos.
    expect(worst(usual, { ahead: 0, drift: 1e-4 })).toBeLessThan(5);
    expect(worst(usual, { ahead: 0, drift: -1e-4 })).toBeLessThan(5);
  });

  it("si un equipo se durmió y su reloj quedó atrás, empieza de nuevo", () => {
    const clock = new SharedClock();
    for (let n = 0; n < 24; n++) clock.add({ sent: n, back: n + 4, there: n + 2 + 1000 });
    expect(clock.ahead).toBe(1000);
    clock.add({ sent: 100, back: 104, there: 102 + 400 });
    expect(clock.ahead).toBe(400);
    expect(clock.readings).toBe(1);
  });
});
