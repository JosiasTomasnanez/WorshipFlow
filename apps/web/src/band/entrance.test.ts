/** El que toma la posta entra por donde el otro equipo va a estar. Se compara con el motor de verdad. */
import { describe, expect, it } from "vitest";
import type { Command } from "../audio/protocol";
import { BLOCK, Rig } from "../audio/rig";
import { arrange, recorded } from "../song/arrangement";
import { demoSong } from "../song/demo";
import { entranceAfter } from "./entrance";

/** Lo que tarda en oírse, en cuadros. */
const LAG = 900;

const plain = demoSong("short");
const { parts } = recorded(plain);
const song = arrange(plain, { parts, order: [0, 1, 2, "click"] });
const { sampleRate, sections, beats } = song.timeline;
const HALF = sampleRate / 2;
const start = (section: number) => Math.round(sections[section]?.start as number);
const enter = (target: number, countIn = 0): Command => ({
  type: "enter",
  ...{ target, countIn, keep: false },
});

/** Un equipo que ya viene tocando, y lo que se sabe de él. */
function playing(...commands: Command[]) {
  const rig = new Rig([], song);
  for (const command of commands) {
    rig.run(command);
    rig.blocks(40);
  }
  return rig;
}
const moment = (rig: Rig) => ({ status: rig.status(), heard: rig.status().position - LAG });

/** Sigue el otro equipo hasta ese instante, y se mira si está justo en ese compás. */
function meets(rig: Rig, least = HALF) {
  const entrance = entranceAfter(song.timeline, moment(rig), least);
  if (!entrance) throw new Error("no hay por dónde entrar");
  const { frame, wait } = entrance;
  expect(wait).toBeGreaterThanOrEqual(least);
  expect(beats.some((one) => one.downbeat && Math.round(one.frame) === frame)).toBe(true);
  rig.blocks(Math.round(wait / BLOCK));
  expect(Math.abs(moment(rig).heard - frame)).toBeLessThanOrEqual(BLOCK);
  return entrance;
}

describe("tomar la posta", () => {
  it("entra en un compás que el otro va a tocar", () => {
    const rig = playing(enter(start(0)));
    for (const least of [0, HALF, sampleRate, 3 * sampleRate]) meets(rig, least);
  });

  it("si todavía cuenta, entra con todos y no antes", () => {
    expect(meets(playing(enter(start(1), 4)), 0).frame).toBe(start(1));
  });

  it("si la parte da vueltas, da la vuelta con ella", () => {
    const rig = playing(enter(start(1)), { type: "loop", section: 1 });
    for (let turn = 0; turn < 12; turn++) {
      const { frame } = meets(rig, sampleRate);
      expect(frame).toBeGreaterThanOrEqual(start(1));
      expect(frame).toBeLessThan(start(2));
    }
  });

  it("si iba a saltar, entra donde cae", () => {
    const rig = playing(enter(start(0)), { type: "jump", target: start(2), when: "bar" });
    const bar = (4 * 60 * sampleRate) / song.tempo;
    expect(meets(rig, bar).frame).toBeGreaterThanOrEqual(start(2));
  });

  it("si se termina antes, no hay por dónde entrar", () => {
    const rig = playing(enter(start(0)), { type: "stop", fade: sampleRate, rewind: true });
    expect(entranceAfter(song.timeline, moment(rig), HALF)).toBeNull();
    expect(entranceAfter(song.timeline, moment(new Rig([], song)), HALF)).toBeNull();
  });
});
