/** Se compara con el motor de verdad, compilado como en el navegador. */
import { describe, expect, it } from "vitest";
import type { Command, Status } from "../audio/protocol";
import { BLOCK, Rig } from "../audio/rig";
import { arrange, recorded } from "../song/arrangement";
import type { Song } from "../song/demo";
import { demoSong } from "../song/demo";
import { forward } from "./forward";

/** Lo que tarda en oírse, en cuadros. */
const LAG = 900;

const plain = demoSong("short");
const { parts } = recorded(plain);
const eager = parts.map((part, index) => ({ ...part, early: index === 2 ? 1 : 0 }));
const built = arrange(plain, { parts: eager, order: [0, 2, "click", 1, 2, "pad", 2] });
const beat = (song: Song) => (song.timeline.sampleRate * 60) / song.tempo;
const start = (song: Song, section: number) => song.timeline.sections[section]?.start as number;
/** Por dónde se entra: en una sin final, después de lo que queda sonando de la de antes. */
const way = (song: Song, section: number) =>
  song.timeline.sections[section]?.again ?? start(song, section);

/** Lo que se ve en la pantalla. Lo demás del motor no viaja. */
const seen = ({ phase, position, entry, pending, looping }: Status) => ({
  phase,
  position,
  entry,
  looping,
  target: pending?.target ?? null,
  lead: pending?.lead ?? null,
});

/** Deja andar al motor tantos golpes, y controla que se hubiera sabido desde el principio dónde iba a estar. */
function foretold(rig: Rig, song: Song, beats: number) {
  const from = rig.status();
  const moment = {
    status: from,
    heard: from.phase === "stopped" ? from.position : from.position - LAG,
  };
  const blocks = Math.ceil((beats * beat(song)) / BLOCK);
  for (let n = 1; n <= blocks; n++) {
    rig.blocks(1);
    const real = rig.status();
    const told = forward(song.timeline, moment, n * BLOCK);
    expect(seen(told.status), `a los ${n} bloques`).toEqual(seen(real));
    expect(told.heard).toBe(real.phase === "stopped" ? real.position : real.position - LAG);
  }
  return rig.status();
}

const enter = (target: number, countIn: number): Command => ({
  type: "enter",
  target: Math.round(target),
  countIn,
  keep: false,
});

describe("lo que se sabe por adelantado", () => {
  it("con todo parado no pasa nada", () => {
    const rig = new Rig([], plain);
    foretold(rig, plain, 4);
  });

  it("la cuenta, la entrada y la canción de corrido hasta que termina", () => {
    const rig = new Rig([], plain);
    rig.run(enter(start(plain, 1), 4));
    rig.blocks(3);
    expect(rig.status().phase).toBe("countIn");
    const beats = (plain.timeline.length - start(plain, 1)) / beat(plain) + 8;
    expect(foretold(rig, plain, beats)).toMatchObject({ phase: "stopped", position: 0 });
  });

  it("un salto pedido, y lo que sigue", () => {
    for (const when of ["beat", "bar", "sectionEnd"] as const) {
      const rig = new Rig([], plain);
      rig.run(enter(start(plain, 0), 0));
      rig.blocks(40);
      rig.run({ type: "jump", target: Math.round(start(plain, 2)), when });
      rig.blocks(20);
      expect(rig.status().pending?.lead).toBeGreaterThan(0);
      foretold(rig, plain, 24);
    }
  });

  it("una parte que se repite, todas las vueltas", () => {
    const rig = new Rig([], plain);
    rig.run(enter(start(plain, 1), 4));
    rig.run({ type: "loop", section: 1 });
    rig.blocks(3);
    const long = (start(plain, 2) - start(plain, 1)) / beat(plain);
    foretold(rig, plain, long * 3 + 6);
    expect(rig.status().looping).toBe(1);
  });

  it("si se la suelta, sigue de largo", () => {
    const rig = new Rig([], plain);
    rig.run(enter(start(plain, 1), 0), { type: "loop", section: 1 });
    rig.blocks(60);
    rig.run({ type: "loop", section: null });
    rig.blocks(2);
    foretold(rig, plain, (start(plain, 2) - start(plain, 1)) / beat(plain) + 4);
  });

  it("la que se adelanta entra antes, y ya cuenta como la parte nueva", () => {
    const rig = new Rig([], built);
    rig.run(enter(start(built, 0), 0));
    rig.blocks(40);
    rig.run({ type: "jump", target: Math.round(start(built, 4)), when: "bar" });
    rig.blocks(5);
    foretold(rig, built, 12);
  });

  it("al llegar a una sin final da vueltas sola", () => {
    const rig = new Rig([], built);
    rig.run(enter(start(built, 1), 0));
    rig.blocks(30);
    const until = (built.timeline.sections[2]?.until ?? 0) - start(built, 1);
    foretold(rig, built, until / beat(built) + 40);
    expect(rig.status().looping).toBe(2);
  });

  it("y se sale de ella con un salto", () => {
    const rig = new Rig([], built);
    rig.run(enter(way(built, 2), 0));
    rig.blocks(200);
    rig.run({ type: "jump", target: Math.round(start(built, 3)), when: "bar" });
    rig.blocks(2);
    foretold(rig, built, 16);
  });
});
