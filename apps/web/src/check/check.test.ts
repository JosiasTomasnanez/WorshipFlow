import { describe, expect, it } from "vitest";
import { ClockWatch } from "../audio/clock-watch";
import { deviceName } from "../ui/device";
import type { Environment } from "./environment";
import type { Measurements, Stretch } from "./measure";
import { report } from "./report";
import { compareSides, judge, missing } from "./verdict";

const environment: Environment = {
  device: "Android 14, Chrome 143",
  apple: false,
  essentials: { webAssembly: true, audioThread: true, files: true },
  sharedMemory: true,
  wakeLock: true,
  midi: true,
  installed: true,
  offline: true,
  persisted: true,
  free: 20e9,
  cores: 8,
};
const clean: Stretch = { seconds: 12, dropouts: 0, lost: 0, margin: 2.8 };
const good: Measurements = {
  environment,
  speed: 80,
  stems: 16,
  steady: clean,
  jumping: { ...clean, margin: 0.1 },
  jumps: [0.05, 0.09],
  crashes: 0,
  failedStems: 0,
  latency: 0.03,
  channels: 2,
  ample: false,
  history: { sound: 0, tracks: 0, played: 0, ample: false },
};
const levels = (results: Measurements) => judge(results).findings.map((finding) => finding.level);

describe("el veredicto", () => {
  it("da por bueno un equipo sin cortes", () => {
    expect(judge(good)).toEqual({
      level: "ready",
      headline: "Listo para tocar en vivo",
      findings: [],
    });
  });

  it("distingue un corte aislado de un equipo que no llega", () => {
    expect(judge({ ...good, steady: { ...clean, dropouts: 1 } }).level).toBe("careful");
    expect(judge({ ...good, steady: { ...clean, lost: 0.05 } }).level).toBe("careful");
    expect(judge({ ...good, steady: { ...clean, dropouts: 3 } }).level).toBe("no");
    expect(judge({ ...good, steady: { ...clean, lost: 0.6 } }).level).toBe("no");
    expect(judge({ ...good, jumping: { ...clean, dropouts: 9 } }).level).toBe("careful");
  });

  it("avisa cuando lee con lo justo o tarda en saltar", () => {
    expect(levels({ ...good, steady: { ...clean, margin: 0.4 } })).toEqual(["careful"]);
    expect(levels({ ...good, jumps: [0.1, 1.8] })).toEqual(["careful"]);
  });

  it("si no llega a tiempo prepara más, y después cuenta cómo le fue", () => {
    const short = { ...good, steady: { ...clean, lost: 0.05 } };
    expect(judge(short).findings[0]?.advice).toContain("repetí la prueba");
    // Ya preparaba todo lo que se puede.
    expect(judge({ ...short, ample: true }).findings[0]?.advice).not.toContain("repetí");
    // A las pistas que no llegan, eso no les sirve.
    const unread = { ...good, steady: { ...clean, dropouts: 1 } };
    expect(judge(unread).findings[0]?.advice).not.toContain("repetí");
    const better = judge({ ...good, ample: true });
    expect(better.level).toBe("ready");
    expect(better.findings.map(({ title }) => title)).toEqual([
      "Prepara más sonido por adelantado",
    ]);
  });

  it("si la app no quedó guardada, no dice que está listo", () => {
    const unsaved = judge({ ...good, environment: { ...environment, offline: false } });
    expect(unsaved.level).toBe("careful");
    expect(unsaved.findings[0]?.title).toBe("Todavía no se puede usar sin internet");
  });

  it("un consejo no baja la nota", () => {
    const iphone = { ...environment, apple: true, installed: false };
    const results = { ...good, environment: iphone, locked: 0.2, ears: "swapped" } as const;
    expect(judge(results).level).toBe("ready");
    expect(levels(results)).toEqual(["tip", "tip", "tip"]);
  });

  it("confirma lo que se probó de oído", () => {
    expect(compareSides("left", "right")).toBe("separate");
    expect(compareSides("right", "left")).toBe("swapped");
    expect(compareSides("both", "both")).toBe("mixed");
    expect(compareSides("left", "none")).toBe("silent");
    const heard = { ...good, ears: "separate", locked: 1 } as const;
    expect(judge(heard).level).toBe("ready");
    expect(levels(heard)).toEqual(["ready", "ready"]);
  });

  it("explica qué falta en un navegador que no sirve", () => {
    expect(missing(environment)).toBeNull();
    const old = { ...environment.essentials, audioThread: false };
    expect(missing({ ...environment, essentials: old })?.advice).toContain("Chrome");
    expect(missing({ ...environment, apple: true, essentials: old })?.advice).toContain("iOS 16.4");
    const secret = { ...environment.essentials, files: false };
    expect(missing({ ...environment, essentials: secret })?.advice).toContain("incógnito");
  });
});

describe("el reloj del audio", () => {
  interface Conditions {
    /** Cuánto falta, y en qué segundo. */
    gaps?: Record<number, number>;
    drift?: number;
    /** El reloj del audio avanza de a saltitos: 20 ms en un celular, el doble con bluetooth. */
    step?: number;
    /** Cuántas veces por segundo se llega a mirar. */
    looks?: number;
  }
  const run = ({ gaps = {}, drift = 0, step = 0.02, looks = 40 }: Conditions) => {
    const watch = new ClockWatch();
    for (let n = 0; n < 30 * looks; n++) {
      const wall = n / looks + Math.sin(n * 7) * 0.003;
      const missed = Object.entries(gaps).reduce(
        (sum, [at, gap]) => sum + (wall > +at ? gap : 0),
        0,
      );
      watch.add(wall, Math.floor((wall * (1 - drift) - missed) / step) * step);
    }
    return watch.lost();
  };

  it("no inventa cortes donde no hay", () => {
    expect(run({})).toBe(0);
    // Dos relojes nunca van exactamente a la misma velocidad.
    expect(run({ drift: 0.0001 })).toBe(0);
  });

  it("suma lo que faltó", () => {
    expect(run({ gaps: { 7: 0.05 } })).toBeCloseTo(0.05, 1);
    expect(run({ gaps: { 2: 0.1, 12: 0.2, 22: 0.3 } })).toBeCloseTo(0.6, 1);
  });

  it("con la pantalla trabada no confunde llegar tarde a mirar con un corte", () => {
    for (const looks of [5, 7, 9, 11]) {
      expect(run({ step: 0.043, looks })).toBe(0);
      expect(run({ step: 0.043, looks, gaps: { 12: 0.05 } })).toBeCloseTo(0.05, 1);
    }
  });
});

describe("el nombre del equipo", () => {
  const webkit = "AppleWebKit/605.1.15 (KHTML, like Gecko)";
  it.each([
    [
      `Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) ${webkit} Version/18.2 Mobile/15E148 Safari/604.1`,
      5,
      "iPhone, Safari 18.2",
    ],
    [
      `Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) ${webkit} Version/17.4 Safari/605.1.15`,
      5,
      "iPad, Safari 17.4",
    ],
    [
      `Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) ${webkit} Version/17.4 Safari/605.1.15`,
      0,
      "Mac, Safari 17.4",
    ],
    [
      "Mozilla/5.0 (Linux; Android 14; SM-A146M) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Mobile Safari/537.36",
      5,
      "Android 14, Chrome 143",
    ],
    [
      "Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/27.0 Chrome/125.0.0.0 Mobile Safari/537.36",
      5,
      "Android 13, Samsung Internet 27",
    ],
    [
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36 Edg/143.0.0.0",
      0,
      "Windows, Edge 143",
    ],
  ])("%s", (agent, touch, name) => {
    expect(deviceName(agent, touch)).toBe(name);
  });
});

it("el texto para compartir cuenta lo importante", () => {
  const results: Measurements = { ...good, steady: { ...clean, dropouts: 1 }, ears: "separate" };
  const text = report(judge(results), results);
  expect(text).toContain("WorshipFlow: sirve, con cuidado");
  expect(text).toContain("Android 14, Chrome 143");
  expect(text).toContain("- Hubo algún corte breve");
  expect(text).toContain("16 pistas: 12 s, 1 cortes, 0 ms perdidos, reserva mínima 2,8 s");
  expect(text).toContain("Izquierda y derecha: separadas");
  expect(text).toContain("con la reserva común");
  expect(text).toContain("Tocando: todavía nada");
  const history = { sound: 3, tracks: 1, played: 1510, ample: true };
  expect(report(judge(results), { ...results, history })).toContain(
    "Tocando, 25 minutos con más reserva: 3 cortes del sonido y 1 de las pistas",
  );
});
