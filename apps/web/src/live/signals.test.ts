import { describe, expect, it } from "vitest";
import type { Status } from "../audio/protocol";
import { demoSong, type Song } from "../song/demo";
import { QUIET, type Source, STILL } from "./look";
import { Signaler } from "./signaler";
import {
  between,
  type Cue,
  deckOf,
  deckText,
  LAST_FIRST,
  noteOf,
  readSignals,
  type Signals,
  toldOf,
  USUAL,
} from "./signals";

const hymn = demoSong("full");
const ON: Signals = { ...USUAL, to: "Luces", songs: true, parts: true };
const cue = (more: Partial<Cue> = {}): Cue => ({
  song: 2,
  slide: 3,
  part: { section: 1, kind: "verse" },
  ...more,
});

describe("qué se avisa", () => {
  it("la primera vez, todo, y la canción antes que su letra", () => {
    expect(between(null, cue(), ON)).toEqual([
      { note: ON.song, force: 2 },
      { note: ON.slide, force: 3 },
      { note: noteOf("verse", ON), force: 127 },
    ]);
  });

  it("después, solo lo que cambió", () => {
    expect(between(cue(), cue(), ON)).toEqual([]);
    expect(between(cue(), cue({ slide: 4 }), ON)).toEqual([{ note: ON.slide, force: 4 }]);
    expect(between(cue(), cue({ slide: 0 }), ON)).toEqual([{ note: ON.blank, force: 127 }]);
    // Con más de las que se pueden nombrar, queda la que estaba.
    expect(between(cue(), cue({ slide: null }), ON)).toEqual([]);
  });

  it("dos coros seguidos son dos avisos, aunque la letra sea la misma", () => {
    const [one, two] = [
      cue({ part: { section: 4, kind: "chorus" } }),
      cue({ part: { section: 5, kind: "chorus" } }),
    ];
    expect(between(one, two, ON)).toEqual([{ note: noteOf("chorus", ON), force: 127 }]);
  });

  it("en otra canción la letra se dice de nuevo, aunque tenga el mismo número", () => {
    expect(between(cue(), cue({ song: 3 }), ON).slice(0, 2)).toEqual([
      { note: ON.song, force: 3 },
      { note: ON.slide, force: 3 },
    ]);
  });

  it("lo que no eligieron no se manda", () => {
    expect(between(null, cue(), { ...ON, songs: false, words: false, parts: false })).toEqual([]);
  });

  it("lo guardado que no sirve queda como siempre", () => {
    expect(readSignals(null)).toEqual(USUAL);
    expect(readSignals({ to: "Luces", channel: 17, slide: -1, first: 127, words: "sí" })).toEqual({
      ...USUAL,
      to: "Luces",
    });
    expect(readSignals({ ...ON, first: LAST_FIRST })).toEqual({ ...ON, first: LAST_FIRST });
    expect(readSignals({ ...ON, clock: 7 }).clock).toBeNull();
  });

  it("el tempo puede ir a otro aparato, y hay que buscar a los dos", () => {
    expect(toldOf(USUAL)).toEqual([]);
    expect(toldOf(readSignals({ ...USUAL, clock: "Delay" }))).toEqual(["Delay"]);
    expect(toldOf({ ...ON, clock: "Delay" })).toEqual(["Luces", "Delay"]);
    expect(toldOf({ ...ON, clock: "Luces" })).toEqual(["Luces"]);
  });
});

describe("la letra para el otro programa", () => {
  it("cada diapositiva va una sola vez, separada por un renglón vacío", () => {
    const deck = deckOf(hymn);
    expect(new Set(deck).size).toBe(deck.length);
    expect(deck.length).toBeGreaterThan(2);
    expect(deckText(hymn).split("\n\n")).toEqual(deck);
    expect(deckText(hymn)).not.toMatch(/[[\]]/);
  });
});

/** Lo que recibiría el otro programa: a qué hora, qué nota y con qué fuerza. */
class Ear {
  readonly heard: { at: number; note: number; force: number }[] = [];
  readonly downs = new Set<number>();
  send(to: string, [status = 0, note = 0, force = 0]: readonly number[], at: number) {
    expect(to).toBe("Luces");
    if ((status & 0xf0) === 0x90) this.heard.push({ at, note, force });
  }
}

const RATE = hymn.timeline.sampleRate / 1000;
const source = (more: Partial<Status>, still = false): Source => {
  const status: Status = { ...STILL, phase: "playing", ready: true, ...more };
  return { status, heard: status.position, still, intent: QUIET, time: 0 };
};

/** Toca desde un cuadro durante un rato, mirando cada tanto. */
function perform(
  ear: Ear,
  song: Song,
  from: number,
  seconds: number,
  every: number,
  more: Partial<Status> = {},
) {
  const signaler = new Signaler(ear, () => ON);
  signaler.show({ song, whole: hymn, place: 1 });
  for (let now = 0; now < seconds * 1000; now += every) {
    signaler.tick(source({ ...more, position: from + now * RATE, entry: from }), now);
  }
}

describe("cuándo se avisa", () => {
  const [, second] = hymn.sections;
  const start = second?.start ?? 0;
  const from = start - 2000 * RATE;
  const parts = (ear: Ear) =>
    ear.heard.filter(({ note }) => note === noteOf(second?.kind ?? "intro", ON));

  it("la parte llega justo cuando empieza, con la app a la vista o atrás de otra", () => {
    for (const every of [16, 250, 1000]) {
      const ear = new Ear();
      perform(ear, hymn, from, 4, every);
      expect(parts(ear)).toHaveLength(1);
      expect(Math.abs((parts(ear)[0]?.at ?? 0) - 2000)).toBeLessThanOrEqual(25);
    }
  });

  it("espera a que se oiga, aunque el motor ya esté más adelante", () => {
    const [late, jump] = [90, 3000];
    const chorus = hymn.sections.find(({ kind }) => kind === "chorus")?.start ?? 0;
    for (const every of [16, 250]) {
      const ear = new Ear();
      const signaler = new Signaler(ear, () => ON);
      signaler.show({ song: hymn, whole: hymn, place: 1 });
      // La página ya llevaba un rato abierta.
      const opened = 60_000;
      for (let now = 0; now < 6000; now += every) {
        // Suena la intro, y a los tres segundos salta al coro: lo que ya salió se sigue oyendo.
        const [entry, at] = now < jump ? [0, now] : [chorus, now - jump];
        const lead = (jump - now) * RATE;
        const pending = lead > 0 ? { target: chorus, lead, looped: false } : null;
        const { heard, ...rest } = source({ position: entry + at * RATE, entry, pending });
        signaler.tick({ ...rest, heard: heard - late * RATE }, opened + now);
      }
      const when = (kind: "intro" | "chorus") =>
        (ear.heard.find(({ note }) => note === noteOf(kind, ON))?.at ?? 0) - opened;
      expect(Math.abs(when("intro") - late)).toBeLessThanOrEqual(25);
      expect(Math.abs(when("chorus") - jump - late)).toBeLessThanOrEqual(25);
    }
  });

  it("si repiten la parte, no se avisa la que ya no viene", () => {
    const ear = new Ear();
    perform(ear, hymn, from, 1.9, 16, { looping: 0 });
    expect(parts(ear)).toHaveLength(0);
  });

  it("parada, avisa una vez y se queda callada", () => {
    const ear = new Ear();
    const signaler = new Signaler(ear, () => ON);
    signaler.show({ song: hymn, whole: hymn, place: 1 });
    for (let now = 0; now < 3000; now += 16) signaler.tick(source({ phase: "stopped" }, true), now);
    expect(ear.heard.map(({ note }) => note)).toEqual([ON.song, ON.blank]);
  });

  it("la primera parte se avisa cuando entra la música, no mientras se cuenta", () => {
    const ear = new Ear();
    const signaler = new Signaler(ear, () => ON);
    signaler.show({ song: hymn, whole: hymn, place: 1 });
    const count = 2000 * RATE;
    for (let now = 0; now < 3000; now += 16) {
      const left = now * RATE - count;
      const phase = left < 0 ? "countIn" : "playing";
      signaler.tick(source({ phase, position: left, entry: 0 }), now);
    }
    const [intro, ...more] = ear.heard.filter(({ note }) => note === noteOf("intro", ON));
    expect(more).toEqual([]);
    expect(Math.abs((intro?.at ?? 0) - 2000)).toBeLessThanOrEqual(25);
  });

  it("sin elegir a quién, no manda nada", () => {
    const ear = new Ear();
    const signaler = new Signaler(ear, () => ({ ...ON, to: null }));
    signaler.show({ song: hymn, whole: hymn, place: 1 });
    signaler.tick(source({}), 0);
    expect(ear.heard).toEqual([]);
  });
});
