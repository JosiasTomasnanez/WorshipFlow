import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Deck } from "../audio/deck";
import { type Pad, tonic } from "../audio/pad";
import type { Status } from "../audio/protocol";
import { plain, spell, words } from "../song/chords";
import { demoSong } from "../song/demo";
import { type Intent, look } from "./look";
import { Stage } from "./stage";

const song = demoSong("full");
const BEAT = 31_500;
const BAR = BEAT * 4;
const [INTRO, VERSE, CHORUS] = [0, 1, 2];
const start = (section: number) => song.sections[section]?.start as number;

const status = (changes: Partial<Status> = {}): Status => ({
  phase: "playing",
  position: 0,
  ready: true,
  pending: null,
  looping: null,
  ending: false,
  dropouts: 0,
  time: 0,
  ...changes,
});
const intent: Intent = { padOnly: false, entry: 0, soon: false };
const at = (position: number, changes: Partial<Status> = {}, extra: Partial<Intent> = {}) =>
  look(song, status({ position, ...changes }), position, { ...intent, ...extra });

describe("la canción de ejemplo", () => {
  it("coincide con la que genera el motor", () => {
    expect(song.timeline.length).toBe((song.sections.at(-1)?.end as number) + BAR);
    expect(song.timeline.beats[5]).toEqual({ frame: 5 * BEAT, downbeat: false });
    expect(song.sections.map((section) => section.bars)).toEqual([4, 8, 8, 4, 8, 8, 8, 2]);
  });
});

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
    const entering = { phase: "countIn" } as const;
    const from = start(CHORUS) - BAR;
    const counts = [0, 1, 2, 3].map((n) => at(from + n * BEAT + 5, entering, { entry: CHORUS }));
    expect(counts.map((view) => view.countdown)).toEqual([4, 3, 2, 1]);
    expect(counts.map((view) => view.beat)).toEqual([0, 1, 2, 3]);
    expect(counts[0]).toMatchObject({ mode: "countIn", section: CHORUS, line: 0 });
  });

  it("la entrada no se confunde con un salto pedido", () => {
    const pending = { target: start(CHORUS), lead: BEAT, looped: false };
    const changes = { phase: "countIn", pending } as const;
    expect(at(start(CHORUS) - BEAT, changes, { entry: CHORUS })).toMatchObject({
      queued: null,
      next: CHORUS + 1,
    });
  });

  it("muestra el salto pedido y cuánto falta para oírlo", () => {
    const pending = { target: start(CHORUS), lead: BEAT * 2, looped: false };
    // Se oye un poco después de calcularse: la cuenta va con lo que se oye.
    const view = look(song, status({ position: 1000, pending }), 500, { ...intent, soon: true });
    expect(view).toMatchObject({
      next: CHORUS,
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
});

describe("un toque", () => {
  let current: Status;
  const deck = {
    play: vi.fn(),
    stop: vi.fn(),
    jump: vi.fn(),
    repeat: vi.fn(),
    cancelJump: vi.fn(),
    setStem: vi.fn(),
    setClick: vi.fn(),
    status: () => current,
    heardPosition: () => current.position,
  };
  const pad = { play: vi.fn(), stop: vi.fn(), setLevel: vi.fn() };
  let stage: Stage;

  beforeEach(() => {
    current = status({ phase: "stopped" });
    stage = new Stage(song, deck as unknown as Deck, pad as unknown as Pad);
    vi.clearAllMocks();
  });

  it("empezar cuenta un compás", () => {
    stage.start();
    expect(deck.jump).toHaveBeenCalledWith(0, "now");
    expect(deck.play).toHaveBeenCalledWith(4);
  });

  it("en otra parte espera a que termine esta, y el segundo toque la adelanta", () => {
    current = status({ position: start(VERSE) + 100 });
    stage.goTo(CHORUS);
    expect(deck.jump).toHaveBeenLastCalledWith(start(CHORUS), "sectionEnd");
    current = status({
      position: start(VERSE) + 200,
      pending: { target: start(CHORUS), lead: BAR * 7, looped: false },
    });
    expect(stage.view().queued?.soon).toBe(false);
    stage.goTo(CHORUS);
    expect(deck.jump).toHaveBeenLastCalledWith(start(CHORUS), "bar");
    expect(stage.view().queued?.soon).toBe(true);
  });

  it("siguiente sale de la repetición y en el final no hace nada", () => {
    current = status({ position: start(VERSE), looping: VERSE });
    stage.next();
    expect(deck.jump).toHaveBeenLastCalledWith(start(CHORUS), "bar");
    deck.jump.mockClear();
    current = status({ position: start(song.sections.length - 1) });
    stage.next();
    expect(deck.jump).not.toHaveBeenCalled();
  });

  it("solo pad apaga la banda, y desde ahí se vuelve con la cuenta", () => {
    current = status({ position: start(VERSE) + 100 });
    stage.padOnly();
    expect(pad.play).toHaveBeenCalledWith("D");
    expect(deck.stop).toHaveBeenCalledWith(1.5, false);
    current = status({ phase: "stopped", position: start(VERSE) + 9000 });
    expect(stage.view().mode).toBe("padOnly");
    stage.goTo(CHORUS);
    expect(deck.jump).toHaveBeenLastCalledWith(start(CHORUS), "now");
    expect(deck.play).toHaveBeenLastCalledWith(4);
    expect(stage.view().mode).toBe("waiting");
  });

  it("mientras la banda se apaga ya muestra que queda solo el pad", () => {
    current = status({ position: start(VERSE), looping: VERSE });
    stage.padOnly();
    current = status({ position: start(VERSE), looping: VERSE, ending: true });
    expect(stage.view().mode).toBe("padOnly");
    stage.silencePad();
    expect(deck.stop).toHaveBeenLastCalledWith(1.5, true);
    expect(stage.view().mode).toBe("playing");
    current = status({ phase: "stopped", looping: VERSE });
    expect(stage.view()).toMatchObject({ mode: "waiting", repeating: false });
  });

  it("durante la cuenta se puede cambiar por dónde entrar", () => {
    stage.start();
    current = status({ phase: "countIn", position: -BEAT });
    stage.goTo(VERSE);
    expect(deck.jump).toHaveBeenLastCalledWith(start(VERSE), "now");
    expect(deck.play).toHaveBeenCalledTimes(1);
    expect(stage.view().section).toBe(VERSE);
  });

  it("el pedal derecho empieza, sigue y vuelve a entrar", () => {
    stage.advance();
    expect(deck.play).toHaveBeenCalledTimes(1);
    current = status({ position: start(VERSE) });
    stage.advance();
    expect(deck.jump).toHaveBeenLastCalledWith(start(CHORUS), "bar");
    stage.padOnly();
    current = status({ phase: "stopped", position: start(CHORUS) + 50 });
    stage.advance();
    expect(deck.jump).toHaveBeenLastCalledWith(start(CHORUS), "now");
    expect(deck.play).toHaveBeenCalledTimes(2);
  });

  it("una perilla mueve todos los instrumentos de su grupo", () => {
    const drums = stage.channels().find((channel) => channel.id === "drums");
    expect(drums?.name).toBe("Batería");
    stage.setChannel({ id: "drums", name: "", gain: 0.5, route: { left: 1, right: 1 } });
    expect(deck.setStem.mock.calls.map(([stem]) => stem)).toEqual([1, 2, 3, 4, 5]);
    expect(deck.setStem).toHaveBeenLastCalledWith(5, 0.5, { left: 1, right: 1 });
  });
});

describe("los acordes", () => {
  it("se escriben con letras o con nombres", () => {
    expect(["D", "A7", "F#m7", "Bb", "A/C#"].map((chord) => spell(chord, "latin"))).toEqual([
      "Re",
      "La7",
      "Fa#m7",
      "Sib",
      "La/Do#",
    ]);
    expect(spell("F#m7", "letters")).toBe("F#m7");
  });

  it("no se despegan de su sílaba al cortar el renglón", () => {
    expect(words("[G]fui a Je[D]sús, a[A]")).toEqual([
      [{ chord: "G", text: "fui " }],
      [{ chord: null, text: "a " }],
      [
        { chord: null, text: "Je" },
        { chord: "D", text: "sús, " },
      ],
      [
        { chord: null, text: "a" },
        { chord: "A", text: "" },
      ],
    ]);
    expect(plain("[G]fui a Je[D]sús")).toBe("fui a Jesús");
  });

  it("el pad entiende cualquier tono", () => {
    expect(["C", "D", "F#m", "Gb", "Bb", "Cb"].map(tonic)).toEqual([0, 2, 6, 6, 10, 11]);
  });
});
