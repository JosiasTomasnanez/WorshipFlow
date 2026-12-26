/** Una canción con el motor de verdad, y otro equipo que la sigue por un wifi que demora. */
import { beforeAll, describe, expect, it } from "vitest";
import type { Command, Status } from "../audio/protocol";
import { BLOCK, Rig } from "../audio/rig";
import { look, QUIET, type Source } from "../live/look";
import { arrange, recorded } from "../song/arrangement";
import { demoSong } from "../song/demo";
import { Announcer } from "./announcer";
import { forward } from "./forward";
import type { Now } from "./wire";

const plain = demoSong("short");
const { parts } = recorded(plain);
const song = arrange(plain, { parts, order: [0, 2, "click", 1, 2, 1] });
const { timeline } = song;
const RATE = timeline.sampleRate / 1000;
const BEAT = (RATE * 60_000) / song.tempo;
const start = (section: number) => Math.round(timeline.sections[section]?.start as number);

/** Lo que tarda en oírse, en milisegundos, y cada cuántos bloques el equipo pide más audio. */
const LAG = 40;
const BURST = 8;
/** Cuánto se equivoca el otro equipo al calcular la hora de acá. */
const CLOCK_ERROR = 3;

interface Run {
  messages: number;
  /** Las partes que fue mostrando cada uno, y cuándo empezó con cada una. */
  leader: { section: number; at: number }[];
  follower: { section: number; at: number }[];
  /** Lo que se fueron separando en lo que se oye, en milisegundos. */
  errors: number[];
}

/** Toca tantos segundos. `touches` dice qué se pide y cuándo, y `delays` lo que tarda cada mensaje. */
function run(seconds: number, touches: [number, Command][], delay: (nth: number) => number): Run {
  const rig = new Rig([], song);
  const announcer = new Announcer();
  const result: Run = { messages: 0, leader: [], follower: [], errors: [] };
  /** Los mensajes que todavía están viajando, y el último que llegó. */
  const air: { due: number; message: Now }[] = [];
  let known: Now | null = null;
  const waiting = [...touches];
  const step = (BLOCK * BURST) / RATE;
  let tick = 0;

  const note = (list: Run["leader"], status: Status, heard: number, at: number) => {
    const { section, mode } = look(song, status, heard, QUIET);
    if (mode === "playing" && list.at(-1)?.section !== section) list.push({ section, at });
  };

  for (let callback = 0; callback < (seconds * 1000) / step; callback++) {
    const began = rig.time * 1000;
    while (waiting[0] && waiting[0][0] * 1000 <= began)
      rig.run((waiting.shift() as [number, Command])[1]);
    rig.blocks(BURST);
    const status = rig.status();
    const computed = rig.time * 1000;
    // Hasta que el equipo pida más, la pantalla se dibuja una o dos veces con el mismo reloj de audio.
    for (; tick < computed + step; tick += 1000 / 60) {
      if (tick < computed) continue;
      const still = status.phase === "stopped";
      const heard = still ? status.position : status.position - LAG * RATE;
      const time = (computed - LAG) / 1000;
      const source: Source = { status, heard, intent: QUIET, still, time };
      const news = announcer.next(source, timeline, 1, tick);
      if (news) {
        result.messages++;
        const due = Math.max(air.at(-1)?.due ?? 0, tick + delay(result.messages));
        air.push({ due, message: news });
      }
      while (air[0] && air[0].due <= tick) known = (air.shift() as { message: Now }).message;
      note(result.leader, status, heard, tick);
      if (!known) continue;
      const since = known.still ? 0 : (tick + CLOCK_ERROR - known.at) * RATE;
      const told = forward(timeline, known, since);
      note(result.follower, told.status, told.heard, tick);
      const same = told.status.phase === "playing" && told.status.entry === status.entry;
      const real = heard + (tick - computed) * RATE;
      if (same && status.phase === "playing")
        result.errors.push(Math.abs(told.heard - real) / RATE);
    }
  }
  return result;
}

const enter = (target: number, countIn: number): Command => ({
  type: "enter",
  target,
  countIn,
  keep: false,
});
const jump = (section: number, when: "bar" | "sectionEnd"): Command => ({
  type: "jump",
  target: start(section),
  when,
});
/** Casi siempre poco, cada tanto mucho. */
const wifi = (nth: number) => (nth % 5 === 0 ? 180 : 8 + ((nth * 7) % 30));

describe("lo que se manda para que los demás la sigan", () => {
  describe("sin que nadie toque nada", () => {
    let whole: Run;
    beforeAll(() => {
      whole = run(40, [[0.2, enter(0, 4)]], wifi);
    }, 30_000);

    it("pasa de parte en parte al mismo tiempo", () => {
      expect(whole.leader.map(({ section }) => section)).toEqual([0, 1, 2]);
      expect(whole.follower.map(({ section }) => section)).toEqual([0, 1, 2]);
      for (const [index, { at }] of whole.leader.entries()) {
        expect(Math.abs((whole.follower[index]?.at ?? 0) - at)).toBeLessThan(45);
      }
    });

    it("nunca se separan más de lo que se alcanza a ver", () => {
      expect(whole.errors.length).toBeGreaterThan(1500);
      expect(whole.errors.reduce((most, one) => Math.max(most, one), 0)).toBeLessThan(20);
    });

    it("casi no hace falta avisar nada", () => {
      expect(whole.messages).toBeLessThan(40);
    });
  });

  it("si se pide un salto, los demás lo saben antes de que pase", () => {
    const bar = (BEAT * 4) / RATE / 1000;
    const touches: [number, Command][] = [
      [0.2, enter(0, 0)],
      [0.2 + bar * 1.2, jump(3, "bar")],
      [0.2 + bar * 3.1, { type: "loop", section: 3 }],
      [0.2 + bar * 5.4, jump(1, "sectionEnd")],
    ];
    const { leader, follower } = run(bar * 14, touches, wifi);
    expect(follower.map(({ section }) => section)).toEqual(leader.map(({ section }) => section));
    expect(leader.length).toBeGreaterThan(2);
    for (const [index, { at }] of leader.entries()) {
      expect(Math.abs((follower[index]?.at ?? 0) - at)).toBeLessThan(45);
    }
  }, 30_000);

  it("a quien recién llega se le dice aunque no haya cambiado nada", () => {
    const rig = new Rig([], song);
    const source: Source = {
      ...{ status: rig.status(), heard: 0, intent: QUIET, still: true, time: 0 },
    };
    const announcer = new Announcer();
    expect(announcer.next(source, timeline, 1, 0)).toMatchObject({ type: "now", song: 1, at: 0 });
    expect(announcer.next(source, timeline, 1, 16)).toBeNull();
    announcer.forget();
    expect(announcer.next(source, timeline, 1, 32)).toMatchObject({ at: 32 });
    expect(announcer.next(source, timeline, 2, 48)).toMatchObject({ song: 2 });
  });
});
