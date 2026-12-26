/** El reloj MIDI, escuchado como lo escucha un aparato: cuenta pulsos, y de cuánto tardan saca el tempo. */
import { describe, expect, it } from "vitest";
import type { Status } from "../audio/protocol";
import { arrange, recorded } from "../song/arrangement";
import { demoSong, type Song } from "../song/demo";
import { momentSong } from "../song/moment";
import { QUIET, type Source, STILL } from "./look";
import { pulsesIn, Ticker } from "./ticker";

const hymn = demoSong("full");
const RATE = hymn.timeline.sampleRate / 1000;
const BEAT = 60_000 / hymn.tempo;
const PULSE = BEAT / 24;
const chorus = hymn.sections.find(({ kind }) => kind === "chorus")?.start ?? 0;

/** Lo que recibe un aparato, en orden de llegada. */
class Device {
  readonly said: { what: "pulse" | "start" | "stop"; at: number }[] = [];
  send(to: string, [status = 0]: readonly number[], at: number) {
    expect(to).toBe("Delay");
    const what = ({ 248: "pulse", 250: "start", 252: "stop" } as const)[status];
    if (!what) throw new Error(`no es del reloj: ${status}`);
    // Lo que llega con una hora anterior a la de otro que ya salió, se adelantaría.
    expect(at).toBeGreaterThanOrEqual(this.said.at(-1)?.at ?? 0);
    this.said.push({ what, at });
  }
  when = (what: "pulse" | "start" | "stop") =>
    this.said.filter((one) => one.what === what).map(({ at }) => at);
}

const source = (more: Partial<Status>, late = 0): Source => {
  const status: Status = { ...STILL, phase: "playing", ready: true, ...more };
  return { status, heard: status.position - late * RATE, still: false, intent: QUIET, time: 0 };
};

/** La página ya llevaba un rato abierta. */
const OPENED = 60_000;

/** Mira cada `every` milisegundos, y a cada hora le pregunta a `at` en qué anda el motor. */
function watch(
  device: Device,
  song: Song,
  seconds: number,
  every: number,
  at: (now: number) => Source,
) {
  const ticker = new Ticker(device, () => "Delay");
  ticker.show(song, OPENED);
  for (let now = 0; now < seconds * 1000; now += every) ticker.tick(at(now), OPENED + now);
  return ticker;
}

/** Cuánto se aparta cada pulso de donde tenía que caer, si el primero de un golpe cae en `beat`. */
const off = (pulses: number[], beat: number, pulse = PULSE) =>
  pulses.map((at) => {
    const place = (at - OPENED - beat) / pulse;
    return Math.abs(place - Math.round(place)) * pulse;
  });
const most = (all: number[]) => Math.max(...all);

describe("el reloj MIDI", () => {
  it("va desde la cuenta, arranca en el compás y no pierde un pulso", () => {
    const count = 4 * BEAT;
    for (const every of [16, 250, 1000]) {
      const device = new Device();
      watch(device, hymn, 12, every, (now) => {
        const position = (now - count) * RATE;
        return source({ phase: position < 0 ? "countIn" : "playing", position, entry: 0 });
      });
      expect(device.when("start"), `cada ${every}`).toHaveLength(1);
      expect(Math.abs((device.when("start")[0] ?? 0) - OPENED - count)).toBeLessThan(1);
      const pulses = device.when("pulse");
      expect(most(off(pulses, count))).toBeLessThan(1);
      for (const [index, at] of pulses.slice(1).entries()) {
        expect(at - (pulses[index] ?? 0)).toBeCloseTo(PULSE, 0);
      }
      // El primero después de arrancar es el golpe uno, y de ahí en más hay veinticuatro por golpe.
      const inside = pulses.filter((at) => at >= (device.when("start")[0] ?? 0) - 0.01);
      expect(Math.abs((inside[24 * 4] ?? 0) - OPENED - count - 4 * BEAT)).toBeLessThan(1);
      expect(device.when("stop")).toEqual([]);
    }
  });

  it("espera a que se oiga, y una medida que tiembla no le mueve el tempo", () => {
    const device = new Device();
    const late = 90;
    let turn = 0;
    watch(device, hymn, 10, 16, (now) => {
      // Entre dos medidas el error va y viene, hasta tres milisegundos.
      const shake = ((turn++ * 7) % 13) / 2 - 3;
      return source({ position: now * RATE, entry: 0 }, late + shake);
    });
    const pulses = device.when("pulse").slice(48);
    expect(most(off(pulses, late))).toBeLessThan(4);
    const gaps = pulses.slice(1).map((at, index) => at - (pulses[index] ?? 0));
    expect(most(gaps.map((gap) => Math.abs(gap - PULSE)))).toBeLessThan(1);
  });

  it("aunque salten, el pulso sigue: ni uno de más, ni uno de menos", () => {
    const bar = 4 * BEAT;
    for (const every of [16, 250]) {
      const device = new Device();
      const [asked, jump] = [bar * 0.6, bar];
      watch(device, hymn, 10, every, (now) => {
        const [entry, since] = now < jump ? [0, now] : [chorus, now - jump];
        const lead = (jump - now) * RATE;
        // Hasta que lo piden, nadie sabe que va a saltar.
        const pending = now >= asked && lead > 0 ? { target: chorus, lead, looped: false } : null;
        return source({ position: entry + since * RATE, entry, pending });
      });
      const pulses = device.when("pulse");
      expect(most(off(pulses, 0)), `cada ${every}`).toBeLessThan(1);
      const passed = ((pulses.at(-1) ?? 0) - (pulses[0] ?? 0)) / PULSE;
      expect(pulses.length - 1).toBe(Math.round(passed));
      expect(device.when("start")).toHaveLength(1);
    }
  });

  it("si paran, avisa que paró, y a la vuelta arranca de nuevo", () => {
    const device = new Device();
    watch(device, hymn, 9, 16, (now) => {
      if (now >= 3000 && now < 5000) return source({ phase: "stopped", position: 0 });
      return source({ position: (now % 5000) * RATE, entry: 0 });
    });
    const order = device.said.map(({ what }) => what).filter((what) => what !== "pulse");
    expect(order).toEqual(["start", "stop", "start"]);
    const [stop = 0] = device.when("stop");
    expect(stop - OPENED).toBeGreaterThanOrEqual(3000);
    expect(stop - OPENED).toBeLessThan(3050);
    expect(device.when("pulse").filter((at) => at > stop && at < OPENED + 4990)).toEqual([]);
  });

  it("al terminar la canción para solo, y si la cierran también", () => {
    const { length } = hymn.timeline;
    const device = new Device();
    watch(device, hymn, 4, 250, (now) => {
      const position = length + (now - 2000) * RATE;
      return position < length
        ? source({ position, entry: 0 })
        : source({ phase: "stopped", position: 0 });
    });
    expect(device.when("stop")).toHaveLength(1);
    expect(Math.abs((device.when("stop")[0] ?? 0) - OPENED - 2000)).toBeLessThan(20);

    const closed = new Device();
    const ticker = watch(closed, hymn, 2, 16, (now) => source({ position: now * RATE, entry: 0 }));
    ticker.show(null, OPENED + 2000);
    expect(closed.said.at(-1)?.what).toBe("stop");
  });

  it("son veinticuatro por negra, sea cual sea el golpe", () => {
    const moment = (beatsPerBar: number, beatUnit: number) =>
      momentSong(
        { title: "Pausa", moment: { what: "click", key: "D", tempo: 90, beatsPerBar, beatUnit } },
        44_100,
      );
    for (const [song, per] of [
      [moment(4, 4), 24],
      [moment(6, 8), 12],
    ] as const) {
      const [first, second] = song.timeline.beats.map(({ frame }) => frame);
      const found = pulsesIn(song, (first ?? 0) - 1, (second ?? 0) - 1, 0);
      expect(found.map(({ index }) => index)).toEqual(Array.from({ length: per }, (_, at) => at));
    }
  });

  it("en una parte armada de otra manera, sigue los golpes de ese orden", () => {
    const { parts } = recorded(hymn);
    const order = [2, 0, 2, 1].map((part) => part);
    const song = arrange(hymn, { parts, order });
    const end = song.timeline.length;
    const pulses = pulsesIn(song, 0, end, 0);
    const gaps = pulses.slice(1).map(({ frame }, index) => frame - (pulses[index]?.frame ?? 0));
    expect(most(gaps.map((gap) => Math.abs(gap - PULSE * RATE)))).toBeLessThan(2);
  });

  it("sin elegir a quién, no manda nada", () => {
    const device = new Device();
    const ticker = new Ticker(device, () => null);
    ticker.show(hymn, 0);
    ticker.tick(source({}), 0);
    ticker.show(null, 10);
    expect(device.said).toEqual([]);
  });
});
