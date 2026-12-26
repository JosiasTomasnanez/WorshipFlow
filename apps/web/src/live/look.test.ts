import { describe, expect, it } from "vitest";
import type { Status } from "../audio/protocol";
import { arrange, recorded } from "../song/arrangement";
import { demoSong } from "../song/demo";
import { type Intent, look, progress, QUIET } from "./look";

const song = demoSong("full");
const BEAT = 31_500;
const BAR = BEAT * 4;
const [INTRO, VERSE, CHORUS] = [0, 1, 2];
const start = (section: number) => song.sections[section]?.start as number;

const calm: Status = {
  phase: "playing",
  position: 0,
  entry: 0,
  ready: true,
  pending: null,
  queued: null,
  looping: null,
  ending: false,
  lowered: false,
  dropouts: 0,
  time: 0,
};

const at = (position: number, changes: Partial<Status> = {}, intent: Partial<Intent> = {}) =>
  look(song, { ...calm, position, ...changes }, position, { ...QUIET, ...intent });

describe("dónde estamos", () => {
  it("ubica sección, compás, golpe y renglón", () => {
    expect(at(0)).toMatchObject({ mode: "playing", section: INTRO, bar: 0, beat: 0, next: VERSE });
    const middle = start(VERSE) + BAR * 5 + BEAT * 2 + 10;
    expect(at(middle)).toMatchObject({ section: VERSE, bar: 5, beat: 2, line: 2, next: CHORUS });
    expect(at(start(CHORUS) - 1)).toMatchObject({ section: VERSE, bar: 7, beat: 3, line: 3 });
  });

  it("después del último compás se queda en el final", () => {
    const last = song.sections.length - 1;
    expect(at(song.timeline.length - 1)).toMatchObject({ section: last, bar: 1, next: null });
  });

  it("cuenta la entrada mostrando la parte a la que se va", () => {
    const entry = start(CHORUS);
    const counts = [0, 1, 2, 3].map((n) =>
      at(entry - BAR + n * BEAT + 5, { phase: "countIn", entry }),
    );
    expect(counts.map((view) => view.countdown)).toEqual([4, 3, 2, 1]);
    expect(counts.map((view) => view.beat)).toEqual([0, 1, 2, 3]);
    expect(counts[0]).toMatchObject({ mode: "countIn", section: CHORUS, line: 0 });
    // Con unos parlantes Bluetooth el primer golpe tarda en oírse, y no por eso hay cinco.
    expect(at(entry - BAR - 9000, { phase: "countIn", entry })).toMatchObject({
      countdown: 4,
      beat: -1,
    });
  });

  it("con dos compases de cuenta, cuenta los dos", () => {
    const entry = start(CHORUS);
    const views = Array.from({ length: 8 }, (_, n) =>
      at(entry - 2 * BAR + n * BEAT + 5, { phase: "countIn", entry }, { counted: 8 }),
    );
    expect(views.map((view) => view.countdown)).toEqual([8, 7, 6, 5, 4, 3, 2, 1]);
    expect(views.map((view) => view.beat)).toEqual([0, 1, 2, 3, 0, 1, 2, 3]);
  });

  it("mientras suena lo que se adelanta de una parte, ya se está en ella", () => {
    // Está grabado sobre el final de la anterior, y el golpe es el de ese compás.
    const entry = start(CHORUS);
    const early = at(entry - BEAT * 2 + 5, { entry });
    expect(early).toMatchObject({ mode: "playing", section: CHORUS, bar: 0, beat: 2, line: 0 });
    expect(at(entry + BEAT, { entry })).toMatchObject({ section: CHORUS, bar: 0, beat: 1 });
  });

  it("después de un salto no se ve ni un instante la parte que está antes en la grabación", () => {
    const entry = start(CHORUS);
    const status = { ...calm, position: entry + 200, entry };
    // Lo que tarda en oírse por unos parlantes con Bluetooth.
    expect(look(song, status, entry - 9000, QUIET)).toMatchObject({ section: CHORUS, beat: 3 });
  });

  it("se puede entrar por el medio de una parte", () => {
    const entry = start(VERSE) + BAR * 5;
    const view = at(entry - BEAT, { phase: "countIn", entry });
    expect(view).toMatchObject({ section: VERSE, bar: 5, countdown: 1, beat: 3 });
  });

  it("la entrada no se confunde con un salto pedido", () => {
    const entry = start(CHORUS);
    const pending = { target: entry, lead: BEAT, looped: false };
    expect(at(entry - BEAT, { phase: "countIn", pending, entry })).toMatchObject({
      queued: null,
      next: CHORUS + 1,
    });
  });

  it("muestra el salto pedido y cuánto falta para oírlo", () => {
    const pending = { target: start(CHORUS), lead: BEAT * 2, looped: false };
    const status = { ...calm, position: 1000, pending };
    // Se oye un poco después de calcularse: la cuenta va con lo que se oye.
    expect(look(song, status, 500, { ...QUIET, soon: true })).toMatchObject({
      next: CHORUS,
      following: VERSE,
      queued: { section: CHORUS, soon: true, beats: 3 },
    });
  });

  it("repitiendo, muestra lo que viene al soltar", () => {
    const pending = { target: start(VERSE), lead: null, looped: true };
    expect(at(start(VERSE), { looping: VERSE, pending })).toMatchObject({
      repeating: true,
      next: CHORUS,
      queued: null,
    });
  });

  it("parada al principio de una parte espera, y en el medio está en pausa", () => {
    const stopped = { phase: "stopped" } as const;
    expect(at(start(VERSE), stopped)).toMatchObject({ mode: "waiting", beat: -1 });
    const middle = start(VERSE) + BAR * 2 + 900;
    expect(at(middle, stopped)).toMatchObject({ mode: "paused", section: VERSE, bar: 2 });
    // Ya sonó todo: lo próximo es empezar de nuevo, no seguir.
    expect(at(song.timeline.length, stopped).mode).toBe("waiting");
  });

  it("en el rescate muestra que queda solo el pad, también mientras la banda se apaga", () => {
    const rescue = { pad: 2, rescued: true };
    expect(at(start(VERSE) + 50, { phase: "stopped" }, rescue).mode).toBe("padOnly");
    expect(at(start(VERSE) + 50, { ending: true }, rescue).mode).toBe("padOnly");
    expect(at(start(VERSE) + 50, {}, rescue)).toMatchObject({ mode: "playing", pad: 2 });
    // Prendido entre canciones no es un rescate: se puede elegir una parte sin que suene.
    expect(at(start(VERSE), { phase: "stopped" }, { pad: 2 }).mode).toBe("waiting");
  });

  it("en pausa no se olvida de lo que estaba pedido", () => {
    const paused = { phase: "stopped", looping: VERSE } as const;
    expect(at(start(VERSE) + BAR, paused)).toMatchObject({ mode: "paused", repeating: true });
    // Con un salto pedido no se va a repetir, y sigue pedido mientras cuenta.
    const asked = { ...paused, queued: start(CHORUS) + BAR * 8 };
    const jump = { repeating: false, next: 3, queued: { section: 3, soon: false, beats: null } };
    expect(at(start(VERSE) + BAR, asked)).toMatchObject({ mode: "paused", ...jump });
    const counting = { ...asked, phase: "countIn", entry: start(VERSE) + BAR } as const;
    expect(at(start(VERSE) + 5, counting)).toMatchObject({ mode: "countIn", ...jump });
  });

  it("si la primera parte se adelanta, parada al principio espera ahí", () => {
    const sections = song.sections.map((section) => ({
      ...section,
      start: section.start + BEAT,
      end: section.end + BEAT,
    }));
    const later = { ...song, sections };
    const view = look(later, { ...calm, phase: "stopped" }, 0, QUIET);
    expect(view).toMatchObject({ mode: "waiting", section: INTRO, bar: 0, seconds: 0 });
  });

  it("avisa que se está apagando, menos en una pausa: dura un parpadeo", () => {
    expect(at(start(VERSE), { ending: true })).toMatchObject({ mode: "playing", ending: true });
    const pausing = at(start(VERSE), { ending: true }, { pausing: true });
    expect(pausing).toMatchObject({ mode: "playing", ending: false });
  });

  it("dice los segundos que pasaron", () => {
    expect(at(-BAR, { phase: "countIn" }).seconds).toBe(0);
    expect(at(44_100 * 61).seconds).toBe(61);
  });
});

describe("lo recorrido", () => {
  it("va de 0 a 1, y afuera no hay nada", () => {
    expect([100, 150, 199].map((position) => progress(100, 200, position))).toEqual([0, 0.5, 0.99]);
    expect([0, 99, 200, 900].map((position) => progress(100, 200, position))).toEqual([0, 0, 0, 0]);
  });
});

describe("en una parte sin final", () => {
  const { parts } = recorded(song);
  const other = arrange(song, { parts, order: [VERSE, "click", "pad", CHORUS] });
  const [CLICK, PAD, NEXT] = [1, 2, 3];
  const from = (section: number) => other.sections[section]?.start as number;
  const see = (position: number, changes: Partial<Status> = {}) =>
    look(other, { ...calm, position, ...changes }, position, QUIET);

  it("da vueltas sola, y no por eso está repitiendo", () => {
    const view = see(from(CLICK) + BAR * 2 + BEAT, { looping: CLICK });
    expect(view).toMatchObject({ section: CLICK, beat: 1, line: -1, next: PAD, repeating: false });
  });

  it("solo con el pad no hay pulso que mostrar", () => {
    expect(see(from(PAD) + BAR + BEAT, { looping: PAD })).toMatchObject({ section: PAD, beat: -1 });
  });

  it("el tiempo de la canción se queda quieto", () => {
    const seconds = (at: number) => see(at).seconds;
    const verse = Math.floor((8 * BAR) / 44_100);
    expect(seconds(from(CLICK))).toBe(verse);
    expect(seconds(from(CLICK) + BAR * 4)).toBe(verse);
    expect(seconds(from(NEXT))).toBe(verse);
    expect(seconds(from(NEXT) + 44_100 * 3)).toBe(Math.floor((8 * BAR) / 44_100 + 3));
  });

  it("parada en el medio no está en pausa: se empieza de nuevo por ella", () => {
    expect(see(from(PAD) + BAR * 2, { phase: "stopped" }).mode).toBe("waiting");
  });
});
