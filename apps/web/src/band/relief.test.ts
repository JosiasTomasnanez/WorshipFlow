import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Status } from "../audio/protocol";
import { look, QUIET, STILL } from "../live/look";
import { demoSong, type Song } from "../song/demo";
import type { Follower } from "./follower";
import { forward } from "./forward";
import { matches, placeOf, Relief } from "./relief";

const song = demoSong("short");
const { timeline } = song;
const { sampleRate } = timeline;
const second = (time: number) => Math.round(time * sampleRate);
const chorus = 2;
const start = (section: number) => Math.round(timeline.sections[section]?.start as number);

let now = 0;
beforeEach(() => {
  now = 1000;
  vi.stubGlobal("performance", { now: () => now });
});

/** El otro equipo, que viene tocando desde `from`. Con `null` está parado. */
function other(from: number | null, news: object = {}) {
  const since = now;
  const status = { ...STILL, phase: "playing", position: from ?? 0, entry: 0 } as Status;
  const moment = () =>
    from === null
      ? { status: STILL, heard: start(chorus) }
      : forward(timeline, { status, heard: from }, ((now - since) * sampleRate) / 1000);
  const view = () => look(song, moment().status, moment().heard, QUIET);
  const base = { song, turn: { at: 0 }, lineup: null, link: "in", you: { may: false } };
  const hands = { pause: vi.fn() };
  const one = { ...base, hands, view, moment, position: () => moment().heard, subscribe: () => {} };
  return { ...one, ...news } as unknown as Follower & typeof one;
}

/** Lo que tarda este equipo en tener lista una parte. */
function stageAfter(wait: number) {
  let asked = { frame: -1, at: 0 };
  return {
    cue(frame: number) {
      if (asked.frame !== frame) asked = { frame, at: now };
      return now - asked.at >= wait;
    },
    join: vi.fn(),
    goTo: vi.fn(),
    padOnly: vi.fn(),
  };
}

const list = { at: 0, pick: vi.fn(), sounding: false };
const rows = [{ id: "a", song }];

function taking(follower: Follower, wait = 50) {
  const done = vi.fn();
  const stage = stageAfter(wait);
  const relief = new Relief(follower, done);
  relief.take();
  /** Deja pasar el tiempo, de a un cuadro de pantalla. */
  const pass = (time: number) => {
    for (const until = now + time; now < until; now += 16) {
      relief.tick({ song, stage: stage as never }, rows, list);
    }
  };
  return { relief, stage, done, pass };
}

describe("el equipo de respaldo", () => {
  it("entra en un compás del otro, justo cuando le toca", () => {
    const from = start(chorus) + second(0.3);
    const follower = other(from);
    const { stage, done, pass } = taking(follower);
    let asked = 0;
    stage.join.mockImplementation(() => {
      asked = now;
    });
    pass(700);
    expect(stage.join).toHaveBeenCalledOnce();
    const [frame, wait] = stage.join.mock.calls[0] as [number, number, Status];
    expect(timeline.beats.some((one) => one.downbeat && Math.round(one.frame) === frame)).toBe(
      true,
    );
    // El otro llega a ese compás en el mismo instante en que se va a oír este.
    now = asked + wait * 1000;
    expect(Math.abs(follower.position() - frame)).toBeLessThan(sampleRate / 1000);
    expect(done).not.toHaveBeenCalled();
    pass(50);
    expect(done).toHaveBeenCalledOnce();
  });

  it("si no llega a estar lista, busca otro compás con más tiempo", () => {
    const { stage, pass, done } = taking(other(second(1)), 1700);
    pass(9000);
    expect(stage.join).toHaveBeenCalledOnce();
    expect((stage.join.mock.calls[0] as number[])[1]).toBeGreaterThan(0.08);
    expect(done).toHaveBeenCalledOnce();
  });

  it("si nunca lo está, deja todo listo para empezar a mano", () => {
    const { stage, pass, done } = taking(other(second(1)), Number.POSITIVE_INFINITY);
    pass(14_000);
    expect(stage.join).not.toHaveBeenCalled();
    expect(stage.goTo).toHaveBeenCalledOnce();
    expect(done).toHaveBeenCalledOnce();
  });

  it("si allá no suena nada, queda parado en la misma parte", () => {
    const { stage, pass, done } = taking(other(null));
    pass(50);
    expect(stage.join).not.toHaveBeenCalled();
    expect(done).toHaveBeenCalledOnce();
  });

  it("calla al otro solo si puede manejarlo, y no antes de entrar", () => {
    vi.useFakeTimers({ toFake: ["setTimeout"] });
    const trusted = other(second(1), { you: { may: true } });
    taking(trusted).pass(700);
    expect(trusted.hands.pause).not.toHaveBeenCalled();
    vi.runAllTimers();
    expect(trusted.hands.pause).toHaveBeenCalledOnce();
    for (const news of [{ you: { may: false } }, { you: { may: true }, link: "lost" }]) {
      const quiet = other(second(1), news);
      taking(quiet).pass(700);
      vi.runAllTimers();
      expect(quiet.hands.pause).not.toHaveBeenCalled();
    }
    vi.useRealTimers();
  });

  it("sigue al otro de una canción a otra, y no toca nada si acá suena algo", () => {
    const two: Song = { ...song, id: "otra" };
    const lineup = { rows: [{ id: "a" }, { id: "b" }] };
    const follower = other(null, { song: two, turn: { at: 1 }, lineup });
    const both = [...rows, { id: "b", song: two }];
    const relief = new Relief(follower, () => {});
    const pick = vi.fn();
    relief.tick({ song, stage: null }, both, { at: 0, pick, sounding: true });
    expect(pick).not.toHaveBeenCalled();
    relief.tick({ song, stage: null }, both, { at: 0, pick, sounding: false });
    expect(pick).toHaveBeenCalledWith(1);
    // Mientras tanto, lo de allá no es lo de acá.
    expect(relief.view(song)).toBeNull();
    expect(relief.view(two)).not.toBeNull();
    // La lista de allá puede ser otra: se la busca por la canción.
    expect(placeOf(follower, [{ id: "x", song: two }])).toBe(0);
    expect(placeOf(follower, rows)).toBeNull();
  });

  it("en otro tono, tempo u orden no es la misma", () => {
    expect(matches(song, { ...song })).toBe(true);
    expect(matches(song, { ...song, key: "Bb" })).toBe(false);
    expect(matches(song, { ...song, id: "otra" })).toBe(false);
    const longer = { ...timeline, length: timeline.length + 1 };
    expect(matches(song, { ...song, timeline: longer })).toBe(false);
    const cut = { ...timeline, sections: timeline.sections.slice(1) };
    expect(matches(song, { ...song, timeline: cut })).toBe(false);
  });
});
