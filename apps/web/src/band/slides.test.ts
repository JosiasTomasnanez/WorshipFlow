import { describe, expect, it } from "vitest";
import type { Status } from "../audio/protocol";
import { type Intent, look, QUIET, STILL } from "../live/look";
import { demoSong, type Song } from "../song/demo";
import { ahead, slideNow, slidesOf } from "./slides";

const song = demoSong("full");
const BEAT = 31_500;
const BAR = BEAT * 4;
const [INTRO, VERSE, CHORUS] = [0, 1, 2];
const start = (section: number, of = song) => of.sections[section]?.start as number;

const seen = (
  position: number,
  changes: Partial<Status> = {},
  { of = song, ...intent }: Partial<Intent> & { of?: Song } = {},
) => {
  const status: Status = { ...STILL, phase: "playing", ready: true, position, ...changes };
  const slides = slidesOf(of);
  const now = slideNow(of, slides, look(of, status, position, { ...QUIET, ...intent }), position);
  return typeof now === "number" ? slides[now] : now;
};

/** Lo que se les adelanta a los coristas. */
const after = (
  position: number,
  changes: Partial<Status> = {},
  { of = song, ...intent }: Partial<Intent> & { of?: Song } = {},
) => {
  const status: Status = { ...STILL, phase: "playing", ready: true, position, ...changes };
  const slides = slidesOf(of);
  const view = look(of, status, position, { ...QUIET, ...intent });
  return ahead(of, slides, view, slideNow(of, slides, view, position));
};

const lines = (section: number, count: number, bars = 2) => ({
  ...song.sections[section],
  lines: Array.from({ length: count }, (_, at) => ({
    text: `[D]Renglón [A]${at + 1}`,
    bar: at * bars,
  })),
});
/** La misma, con tantos renglones en el verso, uno cada compás. */
const long = (count: number): Song => ({
  ...song,
  sections: song.sections.map((section, at) =>
    at === VERSE ? { ...section, ...lines(VERSE, count, 1) } : section,
  ) as Song["sections"],
});

describe("la letra para la gente", () => {
  it("va sin acordes, de a cuatro renglones como mucho, y en grupos parejos", () => {
    const sizes = (count: number) =>
      slidesOf(long(count))
        .filter(({ section }) => section === VERSE)
        .map(({ lines }) => lines.length);
    expect([1, 4, 5, 6, 8, 9, 10].map(sizes)).toEqual([
      ...[[1], [4], [3, 2], [3, 3], [4, 4], [3, 3, 3], [4, 3, 3]],
    ]);
    expect(slidesOf(long(6))[0]).toEqual({
      ...{ section: VERSE, bar: 0 },
      lines: ["Renglón 1", "Renglón 2", "Renglón 3"],
    });
  });

  it("en la introducción se ve cómo se llama, y la letra llega medio compás antes", () => {
    expect(seen(0, { phase: "stopped" })).toBe("title");
    expect(seen(start(INTRO))).toBe("title");
    expect(seen(start(VERSE) - BEAT * 2 - 100)).toBe("title");
    expect(seen(start(VERSE) - BEAT * 2 + 100)).toMatchObject({ section: VERSE, bar: 0 });
    expect(seen(start(CHORUS) - BEAT)).toMatchObject({ section: CHORUS });
  });

  it("adentro de una parte pasa al grupo que sigue, también un poco antes", () => {
    const of = long(8);
    const at = start(VERSE) + BAR * 4;
    expect(seen(at - BEAT * 2 - 100, {}, { of })).toMatchObject({ section: VERSE, bar: 0 });
    expect(seen(at - BEAT * 2 + 100, {}, { of })).toMatchObject({ section: VERSE, bar: 4 });
  });

  it("si se repite o se salta, muestra la que viene de verdad", () => {
    const end = start(CHORUS) - BEAT;
    const looping = { start: start(VERSE), end: start(CHORUS) };
    expect(seen(end, { looping } as never)).toMatchObject({ section: VERSE, bar: 0 });
    // A mitad del coro piden volver al verso, en el próximo compás.
    const middle = start(CHORUS) + BAR * 2 + BEAT * 3;
    const pending = { target: start(VERSE), lead: BEAT, looped: false };
    expect(seen(middle, { pending } as never, { soon: true })).toMatchObject({ section: VERSE });
    const later = { ...pending, lead: BEAT * 3 };
    expect(seen(middle - BEAT * 2, { pending: later } as never, { soon: true })).toMatchObject({
      section: CHORUS,
    });
  });

  it("en pausa y mientras se cuenta la entrada, la letra está", () => {
    const entry = start(CHORUS);
    expect(seen(entry - BAR, { phase: "countIn", entry })).toMatchObject({ section: CHORUS });
    expect(seen(entry + BAR, { phase: "stopped" })).toMatchObject({ section: CHORUS });
  });

  it("en un solo, o en un momento sin canción, la pantalla queda negra", () => {
    const silent = { ...song, sections: song.sections.map((one) => ({ ...one, lines: [] })) };
    expect(seen(start(CHORUS) + BAR, {}, { of: silent })).toBeNull();
    const solo = song.sections.map((one, at) => (at === CHORUS ? { ...one, lines: [] } : one));
    expect(seen(start(CHORUS) + BAR, {}, { of: { ...song, sections: solo } })).toBeNull();
    const pad = [{ ...song.sections[0], lines: [], endless: "pad" }] as never;
    expect(seen(0, { phase: "stopped" }, { of: { ...song, sections: pad } })).toBeNull();
  });

  it("a los coristas les adelanta cómo empieza lo que sigue", () => {
    const of = long(8);
    const opening = (section: number) => slidesOf(of).find((one) => one.section === section);
    expect(after(0, { phase: "stopped" }, { of })).toEqual({ section: VERSE, line: "Renglón 1" });
    expect(after(start(VERSE), {}, { of })).toEqual({ section: VERSE, line: "Renglón 5" });
    const chorus = { section: CHORUS, line: opening(CHORUS)?.lines[0] };
    expect(after(start(VERSE) + BAR * 4, {}, { of })).toEqual(chorus);
    // Con el coro ya en la pantalla, un poco antes de que empiece, lo que sigue es lo de después.
    expect(after(start(CHORUS) - BEAT, {}, { of })?.section).toBe(CHORUS + 1);
    const looping = { start: start(VERSE), end: start(CHORUS) };
    expect(after(start(VERSE) + BAR * 4, { looping } as never, { of })).toEqual({
      ...{ section: VERSE, line: "Renglón 1" },
    });
  });

  it("un solo se nombra igual, y al final no hay nada que adelantar", () => {
    const sections = song.sections.map((one, at) => (at === CHORUS ? { ...one, lines: [] } : one));
    expect(after(start(VERSE), {}, { of: { ...song, sections } })).toEqual({
      ...{ section: CHORUS, line: "" },
    });
    expect(after(start(song.sections.length - 1) + BAR)).toBeNull();
  });
});
