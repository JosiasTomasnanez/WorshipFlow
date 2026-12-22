import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { type Deck, LEFT, RIGHT, STEREO } from "../audio/deck";
import { type Pad, tonic } from "../audio/pad";
import type { Status } from "../audio/protocol";
import { demoSong } from "../song/demo";
import { change, freshMix } from "./mix";
import { Stage } from "./stage";

const song = demoSong("full");
const mix = freshMix(song);
const BEAT = 31_500;
const BAR = BEAT * 4;
const [INTRO, VERSE, CHORUS] = [0, 1, 2];
const LAST = song.sections.length - 1;
const start = (section: number) => song.sections[section]?.start as number;
/** Lo que dura un compás, en segundos. */
const COUNT = (60 * 4) / song.tempo;

let current: Status;
const now = (changes: Partial<Status>) => {
  current = {
    phase: "playing",
    position: 0,
    entry: 0,
    ready: true,
    pending: null,
    looping: null,
    ending: false,
    lowered: false,
    dropouts: 0,
    time: 0,
    ...changes,
  };
};
const waitingFor = (section: number) => ({
  target: start(section),
  lead: BAR * 7,
  looped: false,
});

const deck = {
  play: vi.fn(),
  enter: vi.fn(),
  stop: vi.fn(),
  jump: vi.fn(),
  repeat: vi.fn(),
  cancelJump: vi.fn(),
  lowerBand: vi.fn(),
  setGuide: vi.fn(),
  setMaster: vi.fn(),
  setStem: vi.fn(),
  setClick: vi.fn(),
  status: () => current,
  heardPosition: () => current.position,
  outputLevel: (side: number) => [0.2, 0.3][side],
  clickLevel: () => 0.1,
  stemLevel: (stem: number) => stem / 100,
};
/** Recuerda la nota, igual que el de verdad. */
const pad = {
  held: false,
  note: null as number | null,
  play: vi.fn((note: number) => {
    pad.note = note;
  }),
  stop: vi.fn((_release?: number, _delay?: number) => {
    pad.note = null;
  }),
  setLevel: vi.fn(),
  level: () => 0.6,
};
let stage: Stage;

beforeEach(() => {
  vi.useFakeTimers();
  now({ phase: "stopped" });
  Object.assign(pad, { note: null, held: false });
  stage = new Stage(song, deck as unknown as Deck, pad as unknown as Pad, mix);
  vi.clearAllMocks();
});
afterEach(() => {
  vi.useRealTimers();
});

describe("empezar y frenar", () => {
  it("empezar cuenta un compás", () => {
    stage.start();
    expect(deck.enter).toHaveBeenCalledWith(0, 4);
  });

  it("la pantalla responde al toque, sin esperar a que el motor empiece a contar", () => {
    stage.start();
    expect(stage.view()).toMatchObject({ mode: "countIn", countdown: 4, beat: -1, section: INTRO });
    // Si se arrepiente enseguida, vale lo último.
    stage.pause();
    expect(stage.view().mode).toBe("waiting");
    // Y si el audio está en pausa por una llamada, no queda contando para siempre.
    stage.start();
    vi.advanceTimersByTime(300);
    expect(stage.view().mode).toBe("waiting");
  });

  it("después de una pausa sigue desde el principio de ese compás", () => {
    now({ position: start(VERSE) + BAR * 5 + BEAT * 2 });
    stage.playPause();
    expect(deck.stop).toHaveBeenCalledWith(0.12, false);
    now({ position: start(VERSE) + BAR * 5 + BEAT * 2 + 500, ending: true });
    expect(stage.view()).toMatchObject({ mode: "playing", ending: false });
    now({ phase: "stopped", position: start(VERSE) + BAR * 5 + BEAT * 2 + 900 });
    expect(stage.view().mode).toBe("paused");
    stage.playPause();
    expect(deck.enter).toHaveBeenLastCalledWith(start(VERSE) + BAR * 5, 4);
  });

  it("durante la cuenta se puede cambiar por dónde entrar", () => {
    stage.start();
    now({ phase: "countIn", position: -BEAT });
    stage.goTo(VERSE);
    expect(deck.jump).toHaveBeenLastCalledWith(start(VERSE), "now");
    expect(deck.enter).toHaveBeenCalledTimes(1);
  });

  it("para probar, suena desde ahí y sin cuenta", () => {
    stage.listen(start(CHORUS) - BAR);
    expect(deck.jump).toHaveBeenCalledWith(start(CHORUS) - BAR, "now");
    expect(deck.play).toHaveBeenCalledWith();
  });

  it("volver al principio no corta lo que está sonando", () => {
    now({ position: start(CHORUS) });
    stage.rewind();
    expect(deck.jump).not.toHaveBeenCalled();
    now({ phase: "stopped", position: start(CHORUS) });
    stage.rewind();
    expect(deck.jump).toHaveBeenCalledWith(0, "now");
  });

  it("terminar se va de a poco, y se puede arrepentir o cortar ya", () => {
    now({ position: start(CHORUS) });
    stage.togglePad(7);
    stage.finish();
    expect(deck.stop).toHaveBeenLastCalledWith(5, true);
    expect(pad.stop).toHaveBeenLastCalledWith(5);
    now({ position: start(CHORUS), ending: true });
    expect(stage.view().ending).toBe(true);
    stage.keepPlaying();
    expect(deck.play).toHaveBeenCalledTimes(1);
    stage.stopNow();
    expect(deck.stop).toHaveBeenLastCalledWith(0.12, true);
  });
});

describe("ir a otra parte", () => {
  it("espera a que termine esta, y otro toque la adelanta", () => {
    now({ position: start(VERSE) + 100 });
    stage.goTo(CHORUS);
    expect(deck.jump).toHaveBeenLastCalledWith(start(CHORUS), "sectionEnd");
    now({ position: start(VERSE) + 200, pending: waitingFor(CHORUS) });
    expect(stage.view().queued?.soon).toBe(false);
    vi.advanceTimersByTime(700);
    stage.goTo(CHORUS);
    expect(deck.jump).toHaveBeenLastCalledWith(start(CHORUS), "bar");
    expect(stage.view().queued?.soon).toBe(true);
  });

  it("dos toques seguidos, como en Playback, no la cortan por la mitad", () => {
    now({ position: start(VERSE) + 100 });
    stage.goTo(CHORUS);
    now({ position: start(VERSE) + 200, pending: waitingFor(CHORUS) });
    vi.advanceTimersByTime(250);
    stage.goTo(CHORUS);
    expect(deck.jump).toHaveBeenCalledTimes(1);
    expect(stage.view().queued?.soon).toBe(false);
  });

  it("con todo parado solo se elige: nada suena sin querer", () => {
    stage.goTo(CHORUS);
    expect(deck.jump).toHaveBeenCalledWith(start(CHORUS), "now");
    stage.togglePad(7);
    stage.goTo(VERSE);
    expect(deck.jump).toHaveBeenLastCalledWith(start(VERSE), "now");
    expect(deck.enter).not.toHaveBeenCalled();
  });

  it("«siguiente ya» sale de la repetición y en el final no hace nada", () => {
    now({ position: start(VERSE), looping: VERSE });
    stage.advance();
    expect(deck.jump).toHaveBeenLastCalledWith(start(CHORUS), "bar");
    deck.jump.mockClear();
    now({ position: start(LAST) });
    stage.advance();
    expect(deck.jump).not.toHaveBeenCalled();
  });

  it("si ya se había elegido una parte, «ya» es para esa, y una sola vez", () => {
    now({ position: start(CHORUS) + 100 });
    stage.goTo(VERSE);
    now({ position: start(CHORUS) + 200, pending: waitingFor(VERSE) });
    stage.advance();
    stage.advance();
    expect(deck.jump.mock.calls).toEqual([
      [start(VERSE), "sectionEnd"],
      [start(VERSE), "bar"],
    ]);
  });

  it("las flechas van de a una parte, sin pasarse", () => {
    stage.step(-1);
    expect(deck.jump).not.toHaveBeenCalled();
    stage.step(1);
    expect(deck.jump).toHaveBeenLastCalledWith(start(VERSE), "now");
    now({ position: start(CHORUS) + 50 });
    stage.step(-1);
    expect(deck.jump).toHaveBeenLastCalledWith(start(VERSE), "bar");
    now({ position: start(LAST) });
    deck.jump.mockClear();
    stage.step(1);
    expect(deck.jump).not.toHaveBeenCalled();
  });
});

describe("repetir", () => {
  it("una vez más vuelve al principio al terminar, y se puede cancelar", () => {
    now({ position: start(VERSE) + 100 });
    stage.again();
    expect(deck.jump).toHaveBeenLastCalledWith(start(VERSE), "sectionEnd");
    now({ position: start(VERSE) + 200, pending: waitingFor(VERSE) });
    stage.again();
    expect(deck.cancelJump).toHaveBeenCalledTimes(1);
    expect(deck.jump).toHaveBeenCalledTimes(1);
  });

  it("con «una vez más» pedido, el pedal derecho igual va para adelante", () => {
    now({ position: start(VERSE) + 200, pending: waitingFor(VERSE) });
    stage.advance();
    expect(deck.jump).toHaveBeenLastCalledWith(start(CHORUS), "bar");
  });

  it("sin parar reemplaza al salto pedido, y se suelta con otro toque", () => {
    now({ position: start(VERSE) + 200, pending: waitingFor(CHORUS) });
    stage.toggleRepeat();
    expect(deck.cancelJump).toHaveBeenCalledTimes(1);
    expect(deck.repeat).toHaveBeenLastCalledWith(VERSE);
    now({ position: start(VERSE) + 300, looping: VERSE });
    stage.toggleRepeat();
    expect(deck.repeat).toHaveBeenLastCalledWith(null);
  });
});

describe("bajar las pistas", () => {
  it("van y vuelven de a poco, solo con la canción andando", () => {
    stage.toggleBand();
    expect(deck.lowerBand).not.toHaveBeenCalled();
    now({ position: start(VERSE) });
    stage.toggleBand();
    expect(deck.lowerBand).toHaveBeenLastCalledWith(true, 4);
    now({ position: start(VERSE), lowered: true });
    stage.toggleBand();
    expect(deck.lowerBand).toHaveBeenLastCalledWith(false, 2.5);
  });
});

describe("el pad", () => {
  it("de rescate apaga la banda, y desde ahí se vuelve tocando una parte", () => {
    now({ position: start(VERSE) + 100 });
    stage.padOnly();
    expect(pad.play).toHaveBeenCalledWith(tonic("D"));
    expect(deck.stop).toHaveBeenCalledWith(1.5, false);
    now({ phase: "stopped", position: start(VERSE) + 9000 });
    expect(stage.view().mode).toBe("padOnly");
    stage.goTo(CHORUS);
    expect(deck.enter).toHaveBeenLastCalledWith(start(CHORUS), 4);
    // Acompaña la cuenta y se va cuando entró la banda.
    expect(pad.stop).toHaveBeenLastCalledWith(3, COUNT);
  });

  it("no hace falta esperar a que la banda termine de apagarse para volver a entrar", () => {
    now({ position: start(VERSE) + 100 });
    stage.padOnly();
    now({ position: start(VERSE) + 9000, ending: true });
    stage.goTo(CHORUS);
    expect(deck.enter).toHaveBeenLastCalledWith(start(CHORUS), 4);
    expect(deck.jump).not.toHaveBeenCalled();
    expect(stage.view()).toMatchObject({ mode: "countIn", section: CHORUS, countdown: 4 });
  });

  it("prendido a mano se queda cuando entra la banda", () => {
    stage.togglePad(7);
    stage.start();
    expect(pad.stop).not.toHaveBeenCalled();
    now({ position: start(VERSE) + 100 });
    expect(stage.view()).toMatchObject({ mode: "playing", pad: 7 });
    // Si después hace falta el rescate, sigue en la misma nota y se vuelve igual que siempre.
    stage.padOnly();
    expect(pad.play).toHaveBeenCalledTimes(1);
    now({ phase: "stopped", position: start(VERSE) + 9000 });
    stage.goTo(CHORUS);
    expect(deck.enter).toHaveBeenCalledTimes(2);
    expect(pad.note).toBe(7);
  });

  it("cambia de nota con un toque y se apaga con otro", () => {
    stage.togglePad(2);
    stage.togglePad(9);
    expect(pad.note).toBe(9);
    stage.togglePad(9);
    expect(pad.stop).toHaveBeenLastCalledWith(3);
    expect(stage.view().mode).toBe("waiting");
  });

  it("al apagarlo se termina el rescate: tocar una parte vuelve a ser solo elegir", () => {
    now({ position: start(VERSE) + 100 });
    stage.padOnly();
    now({ phase: "stopped", position: start(VERSE) + 9000 });
    stage.silencePad();
    stage.goTo(CHORUS);
    expect(deck.enter).not.toHaveBeenCalled();
  });
});

describe("el pedal derecho", () => {
  it("empieza, sigue y vuelve a entrar", () => {
    stage.advance();
    expect(deck.enter).toHaveBeenLastCalledWith(0, 4);
    now({ position: start(VERSE) });
    stage.advance();
    expect(deck.jump).toHaveBeenLastCalledWith(start(CHORUS), "bar");
    stage.padOnly();
    now({ phase: "stopped", position: start(CHORUS) + 50 });
    stage.advance();
    expect(deck.enter).toHaveBeenLastCalledWith(start(CHORUS), 4);
  });
});

describe("la mezcla", () => {
  it("al cargar le llega entera al motor, y avisa cuáles son guías", () => {
    const again = new Stage(song, deck as unknown as Deck, pad as unknown as Pad, mix);
    expect(again.view().section).toBe(INTRO);
    expect(deck.setGuide.mock.calls).toEqual([[0]]);
    expect(deck.setStem).toHaveBeenCalledTimes(song.stems.length);
    expect(deck.setClick).toHaveBeenCalledWith(0.85 ** 2, STEREO);
    expect(deck.setMaster).toHaveBeenCalledWith(1);
  });

  it("después solo viaja lo que cambió", () => {
    stage.setMix(change(mix, "drums", { level: 0.5, route: LEFT }));
    expect(deck.setStem.mock.calls).toEqual([1, 2, 3, 4, 5].map((stem) => [stem, 0.25, LEFT]));
    expect(deck.setClick).not.toHaveBeenCalled();
    expect(deck.setMaster).not.toHaveBeenCalled();
    expect(pad.setLevel).not.toHaveBeenCalled();
  });

  it("los medidores muestran cada canal, y el pad solo del lado por el que sale", () => {
    const drums = mix.groups.find((group) => group.id === "drums");
    expect(stage.level(drums as (typeof mix.groups)[number])).toBe(0.05);
    expect([stage.outputLevel(0), stage.outputLevel(1)]).toEqual([0.6, 0.6]);
    stage.setMix(change(mix, "pad", { route: RIGHT }));
    expect([stage.outputLevel(0), stage.outputLevel(1)]).toEqual([0.2, 0.6]);
  });
});
