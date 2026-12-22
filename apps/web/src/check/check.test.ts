import { describe, expect, it } from "vitest";
import { ClockWatch } from "./clock-watch";
import { deviceName, type Environment } from "./environment";
import type { Measurements, Stretch } from "./measure";
import { report } from "./report";
import { compareSides, judge, missing } from "./verdict";

const environment: Environment = {
  device: "Android 14, Chrome 143",
  apple: false,
  essentials: { webAssembly: true, sharedMemory: true, audioThread: true, files: true },
  wakeLock: true,
  midi: true,
  installed: true,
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
    const old = { ...environment.essentials, sharedMemory: false };
    expect(missing({ ...environment, essentials: old })?.advice).toContain("Chrome");
    expect(missing({ ...environment, apple: true, essentials: old })?.advice).toContain("iOS 16.4");
    const secret = { ...environment.essentials, files: false };
    expect(missing({ ...environment, essentials: secret })?.advice).toContain("incógnito");
  });
});

describe("el reloj del audio", () => {
  /** El reloj del audio avanza de a 20 ms, como en un celular. */
  const run = (seconds: number, gaps: Record<number, number> = {}, drift = 0) => {
    const watch = new ClockWatch();
    let missed = 0;
    for (let n = 0; n < seconds * 40; n++) {
      const wall = n * 0.025 + Math.sin(n * 7) * 0.003;
      missed += gaps[n] ?? 0;
      watch.add(wall, Math.floor((wall * (1 - drift) - missed) / 0.02) * 0.02);
    }
    return watch.lost();
  };

  it("no inventa cortes donde no hay", () => {
    expect(run(30)).toBe(0);
    // Dos relojes nunca van exactamente a la misma velocidad.
    expect(run(30, {}, 0.0001)).toBe(0);
  });

  it("suma lo que faltó", () => {
    expect(run(30, { 300: 0.05 })).toBeCloseTo(0.05, 1);
    expect(run(30, { 100: 0.1, 500: 0.2, 900: 0.3 })).toBeCloseTo(0.6, 1);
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
});
