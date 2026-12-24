import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { type Deck, LEFT, RIGHT, STEREO } from "../audio/deck";
import { type Pad, tonic } from "../audio/pad";
import type { Status } from "../audio/protocol";
import { demoSong } from "../song/demo";
import { PLAIN } from "./click";
import { type Channel, change, freshMix, setClickApart } from "./mix";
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
    queued: null,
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
  context: { state: "running", resume: vi.fn(async () => {}) },
  play: vi.fn(),
  enter: vi.fn(),
  stop: vi.fn(),
  keepGoing: vi.fn(),
  jump: vi.fn(),
  repeat: vi.fn(),
  cancelJump: vi.fn(),
  lowerBand: vi.fn(),
  setGuide: vi.fn(),
  setMaster: vi.fn(),
  setStem: vi.fn(),
  setClick: vi.fn(),
  setMarking: vi.fn(),
  tryClick: vi.fn(),
  returnBand: vi.fn(),
  status: () => current,
  heardPosition: () => current.position,
  outputLevel: (side: number) => [0.2, 0.3][side],
  clickLevel: (side: number) => [0.1, 0.05][side],
  /** Las pares suenan más de un lado y las impares del otro. */
  stemLevel: (stem: number, side: number) => (stem % 2 === side ? stem / 100 : 0),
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

/** Sonando en el segundo compás de una parte, desde hace un rato. */
const playing = (section: number, changes: Partial<Status> = {}) => {
  now({ position: start(section) + BAR + 100, ...changes });
  stage.view();
  vi.advanceTimersByTime(1000);
};
/** Parada adentro de una parte. */
const stopped = (section: number, changes: Partial<Status> = {}) =>
  now({ phase: "stopped", position: start(section) + 9000, ...changes });

beforeEach(() => {
  vi.useFakeTimers();
  now({ phase: "stopped" });
  Object.assign(pad, { note: null, held: false });
  deck.context.state = "running";
  stage = new Stage(song, deck as unknown as Deck, pad as unknown as Pad, mix);
  vi.advanceTimersByTime(1000);
  vi.clearAllMocks();
});
afterEach(() => {
  vi.useRealTimers();
});

describe("empezar y frenar", () => {
  it("empezar cuenta un compás", () => {
    stage.start();
    expect(deck.enter).toHaveBeenCalledWith(0, 4, false);
  });

  it("si la parte se adelanta un compás entero, cuenta dos: con uno no habría cómo seguirla", () => {
    const sections = song.sections.map((section) => ({ ...section, early: 4 }));
    const early = { ...song, sections };
    const other = new Stage(early, deck as unknown as Deck, pad as unknown as Pad, mix);
    other.start();
    expect(deck.enter).toHaveBeenLastCalledWith(0, 8, false);
    vi.advanceTimersByTime(1000);
    now({ phase: "stopped", position: start(VERSE) + BAR + 500 });
    other.resume();
    expect(deck.enter).toHaveBeenLastCalledWith(start(VERSE) + BAR, 4, true);
  });

  it("cuenta los compases que se elijan, o ninguno", () => {
    stage.setClick({ ...PLAIN, count: 2 });
    stage.start();
    expect(deck.enter).toHaveBeenLastCalledWith(0, 8, false);
    expect(stage.view()).toMatchObject({ mode: "countIn", countdown: 8, beat: -1 });
    now({ phase: "countIn", position: -BEAT * 6, entry: 0 });
    expect(stage.view()).toMatchObject({ countdown: 6, beat: 2 });
    stage.pause();
    now({ phase: "stopped" });
    vi.advanceTimersByTime(1000);
    stage.setClick({ ...PLAIN, count: 0 });
    stage.start();
    expect(deck.enter).toHaveBeenLastCalledWith(0, 0, false);
    // Sin cuenta, lo que se ve enseguida es la canción andando.
    expect(stage.view()).toMatchObject({ mode: "playing", bar: 0, beat: 0, section: INTRO });
  });

  it("para volver después de un rescate cuenta siempre: si no, nadie sabría cuándo entrar", () => {
    stage.setClick({ ...PLAIN, count: 0 });
    playing(VERSE);
    stage.padOnly();
    stopped(VERSE);
    stage.goTo(CHORUS);
    expect(deck.enter).toHaveBeenLastCalledWith(start(CHORUS), 4, false);
    // La próxima, ya sin apuro, vuelve a ser sin cuenta.
    stopped(VERSE);
    vi.advanceTimersByTime(1000);
    stage.resume();
    expect(deck.enter).toHaveBeenLastCalledWith(expect.any(Number), 0, true);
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

  it("después de una pausa sigue desde el principio de ese compás, y como estaba", () => {
    now({ position: start(VERSE) + BAR * 5 + BEAT * 2 });
    stage.playPause();
    expect(deck.stop).toHaveBeenCalledWith(0.12, false);
    now({ position: start(VERSE) + BAR * 5 + BEAT * 2 + 500, ending: true });
    expect(stage.view()).toMatchObject({ mode: "playing", ending: false });
    now({ phase: "stopped", position: start(VERSE) + BAR * 5 + BEAT * 2 + 900 });
    expect(stage.view().mode).toBe("paused");
    stage.playPause();
    expect(deck.enter).toHaveBeenLastCalledWith(start(VERSE) + BAR * 5, 4, true);
  });

  it("una pausa no se olvida de si el salto era «ya»", () => {
    playing(VERSE);
    stage.goTo(CHORUS);
    playing(VERSE, { pending: waitingFor(CHORUS) });
    stage.goTo(CHORUS);
    stage.pause();
    stopped(VERSE, { queued: start(CHORUS) });
    stage.resume();
    expect(stage.view().queued).toMatchObject({ section: CHORUS, soon: true });
  });

  it("durante la cuenta se puede cambiar por dónde entrar", () => {
    stage.start();
    now({ phase: "countIn", position: -BEAT });
    stage.goTo(VERSE);
    expect(deck.jump).toHaveBeenLastCalledWith(start(VERSE), "now");
    expect(deck.enter).toHaveBeenCalledTimes(1);
  });

  it("para probar, suena desde ahí, sin cuenta y con la banda arriba", () => {
    stage.listen(start(CHORUS) - BAR);
    expect(deck.jump).toHaveBeenCalledWith(start(CHORUS) - BAR, "now");
    expect(deck.lowerBand).toHaveBeenCalledWith(false, 0);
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
});

describe("terminar", () => {
  it("se va de a poco, y se puede arrepentir o cortar ya", () => {
    playing(CHORUS);
    stage.finish();
    expect(deck.stop).toHaveBeenLastCalledWith(5, true);
    now({ position: start(CHORUS), ending: true });
    expect(stage.view().ending).toBe(true);
    stage.keepPlaying();
    // Si justo terminó de apagarse, no tiene que volver a empezar: por eso no es «tocar».
    expect(deck.keepGoing).toHaveBeenCalledTimes(1);
    expect(deck.play).not.toHaveBeenCalled();
    stage.stopNow();
    expect(deck.stop).toHaveBeenLastCalledWith(0.12, true);
  });

  it("el pad que se prendió a mano queda sonando, y el del rescate no", () => {
    playing(CHORUS);
    stage.togglePad(7);
    stage.finish();
    expect(pad.note).toBe(7);
    stage.silencePad();
    stage.padOnly();
    playing(CHORUS);
    stage.finish();
    expect(pad.stop).toHaveBeenLastCalledWith(5);
  });

  it("en la cuenta no hay nada que terminar, y dos veces es una", () => {
    now({ phase: "countIn", position: -BEAT });
    stage.finish();
    now({ position: start(CHORUS), ending: true });
    stage.finish();
    expect(deck.stop).not.toHaveBeenCalled();
  });

  it("mientras se apaga, rozar el mapa o una flecha no trae a la banda de vuelta", () => {
    playing(CHORUS, { ending: true });
    stage.goTo(VERSE);
    stage.step(1);
    stage.again();
    stage.toggleRepeat();
    stage.toggleBand();
    for (const order of [deck.jump, deck.repeat, deck.lowerBand, deck.keepGoing]) {
      expect(order).not.toHaveBeenCalled();
    }
    // El pedal hace lo mismo que el botón grande.
    stage.advance();
    expect(deck.keepGoing).toHaveBeenCalledTimes(1);
  });
});

describe("ir a otra parte", () => {
  it("espera a que termine esta, y otro toque la adelanta", () => {
    playing(VERSE);
    stage.goTo(CHORUS);
    expect(deck.jump).toHaveBeenLastCalledWith(start(CHORUS), "sectionEnd");
    playing(VERSE, { pending: waitingFor(CHORUS) });
    expect(stage.view().queued?.soon).toBe(false);
    stage.goTo(CHORUS);
    expect(deck.jump).toHaveBeenLastCalledWith(start(CHORUS), "bar");
    expect(stage.view().queued?.soon).toBe(true);
  });

  it("dos toques seguidos, como en Playback, no la cortan por la mitad", () => {
    playing(VERSE);
    stage.goTo(CHORUS);
    now({ position: start(VERSE) + BAR + 200, pending: waitingFor(CHORUS) });
    vi.advanceTimersByTime(250);
    stage.goTo(CHORUS);
    expect(deck.jump).toHaveBeenCalledTimes(1);
    expect(stage.view().queued?.soon).toBe(false);
  });

  it("tocar la que está sonando es «una vez más», y otro toque lo cancela", () => {
    playing(VERSE);
    stage.goTo(VERSE);
    expect(deck.jump).toHaveBeenLastCalledWith(start(VERSE), "sectionEnd");
    now({ position: start(VERSE) + BAR + 200, pending: waitingFor(VERSE) });
    vi.advanceTimersByTime(250);
    stage.goTo(VERSE);
    expect(deck.cancelJump).not.toHaveBeenCalled();
    vi.advanceTimersByTime(600);
    stage.goTo(VERSE);
    expect(deck.cancelJump).toHaveBeenCalledTimes(1);
    expect(deck.jump).toHaveBeenCalledTimes(1);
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
    playing(VERSE, { looping: VERSE });
    stage.advance();
    expect(deck.jump).toHaveBeenLastCalledWith(start(CHORUS), "bar");
    deck.jump.mockClear();
    playing(LAST);
    stage.advance();
    expect(deck.jump).not.toHaveBeenCalled();
  });

  it("si ya se había elegido una parte, «ya» es para esa, y una sola vez", () => {
    playing(CHORUS);
    stage.goTo(VERSE);
    now({ position: start(CHORUS) + BAR + 200, pending: waitingFor(VERSE) });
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
    playing(CHORUS);
    stage.step(-1);
    expect(deck.jump).toHaveBeenLastCalledWith(start(VERSE), "bar");
    playing(LAST);
    deck.jump.mockClear();
    stage.step(1);
    expect(deck.jump).not.toHaveBeenCalled();
  });
});

describe("un toque que llega tarde", () => {
  it("no hace nada si la parte cambió sola recién: era para la de antes", () => {
    playing(VERSE);
    now({ position: start(CHORUS) + 2000 });
    stage.view();
    vi.advanceTimersByTime(200);
    stage.advance();
    stage.step(1);
    stage.again();
    stage.goTo(CHORUS);
    stage.toggleRepeat();
    expect(deck.jump).not.toHaveBeenCalled();
    expect(deck.repeat).not.toHaveBeenCalled();
    // Ir a otra parte sí: esa se eligió mirándola.
    stage.goTo(INTRO);
    expect(deck.jump).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(400);
    stage.toggleRepeat();
    expect(deck.repeat).toHaveBeenCalledWith(CHORUS);
  });

  it("soltar la repetición se puede siempre", () => {
    playing(VERSE);
    now({ position: start(CHORUS) + 2000, looping: CHORUS });
    stage.view();
    stage.toggleRepeat();
    expect(deck.repeat).toHaveBeenCalledWith(null);
  });

  it("si la pantalla se había trabado, manda lo que se oye", () => {
    playing(VERSE);
    // Recién ahora se entera, pero la parte empezó hace dos compases.
    now({ position: start(CHORUS) + BAR * 2 });
    stage.advance();
    expect(deck.jump).toHaveBeenCalledTimes(1);
  });

  it("al terminar la canción, el pedal no la empieza de nuevo", () => {
    playing(LAST);
    stage.view();
    now({ phase: "stopped" });
    vi.advanceTimersByTime(200);
    stage.advance();
    expect(deck.enter).not.toHaveBeenCalled();
    vi.advanceTimersByTime(400);
    stage.advance();
    expect(deck.enter).toHaveBeenCalledTimes(1);
  });
});

describe("repetir", () => {
  it("una vez más vuelve al principio al terminar, y se puede cancelar", () => {
    playing(VERSE);
    stage.again();
    expect(deck.jump).toHaveBeenLastCalledWith(start(VERSE), "sectionEnd");
    now({ position: start(VERSE) + BAR + 200, pending: waitingFor(VERSE) });
    stage.again();
    expect(deck.cancelJump).toHaveBeenCalledTimes(1);
    expect(deck.jump).toHaveBeenCalledTimes(1);
  });

  it("con «una vez más» pedido, el pedal derecho igual va para adelante", () => {
    playing(VERSE, { pending: waitingFor(VERSE) });
    stage.advance();
    expect(deck.jump).toHaveBeenLastCalledWith(start(CHORUS), "bar");
  });

  it("sin parar reemplaza al salto pedido, y se suelta con otro toque", () => {
    playing(VERSE, { pending: waitingFor(CHORUS) });
    stage.toggleRepeat();
    expect(deck.cancelJump).toHaveBeenCalledTimes(1);
    expect(deck.repeat).toHaveBeenLastCalledWith(VERSE);
    playing(VERSE, { looping: VERSE });
    stage.toggleRepeat();
    expect(deck.repeat).toHaveBeenLastCalledWith(null);
  });
});

describe("bajar la banda", () => {
  it("va y vuelve de a poco, solo con la canción andando", () => {
    stage.toggleBand();
    expect(deck.lowerBand).not.toHaveBeenCalled();
    playing(VERSE);
    stage.toggleBand();
    expect(deck.lowerBand).toHaveBeenLastCalledWith(true, 4);
    playing(VERSE, { lowered: true });
    stage.toggleBand();
    expect(deck.lowerBand).toHaveBeenLastCalledWith(false, 2.5);
  });
});

describe("un momento espontáneo", () => {
  /** Ya pasó un rato desde el toque, y el motor hizo lo que se le pidió. */
  const free = (section: number, changes: Partial<Status> = {}) => {
    playing(section);
    stage.toggleFree();
    playing(section, { looping: section, lowered: true, ...changes });
  };

  it("de un toque la parte se repite, la banda baja y entra el pad", () => {
    playing(VERSE);
    stage.toggleFree();
    expect(deck.repeat).toHaveBeenLastCalledWith(VERSE);
    expect(deck.lowerBand).toHaveBeenLastCalledWith(true, 4);
    expect(deck.returnBand).toHaveBeenCalledTimes(1);
    expect(pad.play).toHaveBeenLastCalledWith(tonic("D"), 4);
    // Apenas se toca el motor todavía no contestó, y no por eso se terminó.
    expect(stage.view().free).toBe("out");
    playing(VERSE, { looping: VERSE, lowered: true });
    expect(stage.view()).toMatchObject({ free: "in", repeating: true, pad: tonic("D") });
    expect(pad.stop).not.toHaveBeenCalled();
  });

  it("con otro toque sigue la canción, y al volver la banda se va el pad", () => {
    free(VERSE);
    stage.toggleFree();
    expect(deck.repeat).toHaveBeenLastCalledWith(null);
    playing(VERSE, { lowered: true });
    expect(stage.view()).toMatchObject({ free: "out", next: CHORUS });
    // Se arrepintió: sigue dando vueltas, sin bajar la banda ni prender el pad de nuevo.
    stage.toggleFree();
    expect(deck.repeat).toHaveBeenLastCalledWith(VERSE);
    expect(deck.lowerBand).toHaveBeenCalledTimes(1);
    expect(pad.play).toHaveBeenCalledTimes(1);
    expect(pad.stop).not.toHaveBeenCalled();
    playing(CHORUS);
    expect(stage.view().free).toBe(null);
    expect(pad.stop.mock.calls).toEqual([[3]]);
  });

  it("en la última no viene nada: la banda vuelve cuando esa misma empieza de nuevo", () => {
    free(LAST);
    stage.toggleFree();
    expect(deck.jump).toHaveBeenLastCalledWith(start(LAST), "sectionEnd");
    playing(LAST, { looping: LAST, lowered: true, pending: waitingFor(LAST) });
    expect(stage.view()).toMatchObject({ free: "out", next: LAST });
  });

  it("tocar una parte también es volver, por esa", () => {
    free(VERSE);
    stage.goTo(CHORUS);
    expect(deck.jump).toHaveBeenLastCalledWith(start(CHORUS), "sectionEnd");
    expect(deck.lowerBand).toHaveBeenCalledTimes(1);
  });

  it("si suben la banda a mano se termina, y si eligieron otro pad ese queda", () => {
    free(VERSE);
    stage.togglePad(9);
    pad.stop.mockClear();
    playing(VERSE, { looping: VERSE });
    expect(stage.view()).toMatchObject({ free: null, repeating: true, pad: 9 });
    expect(pad.stop).not.toHaveBeenCalled();
  });

  it("si el pad ya estaba, no lo toca", () => {
    stage.togglePad(4);
    free(VERSE);
    expect(pad.play).toHaveBeenCalledTimes(1);
    playing(CHORUS);
    expect(stage.view()).toMatchObject({ free: null, pad: 4 });
  });

  it("una pausa en el medio no lo apaga", () => {
    free(VERSE);
    stage.pause();
    stopped(VERSE, { looping: VERSE, lowered: true });
    stage.resume();
    expect(deck.enter).toHaveBeenLastCalledWith(start(VERSE), 4, true);
    expect(pad.stop).not.toHaveBeenCalled();
    expect(stage.view().free).toBe("in");
  });

  it("si termina en un rescate, el pad se queda", () => {
    free(VERSE);
    stage.padOnly();
    stopped(VERSE);
    vi.advanceTimersByTime(1000);
    expect(stage.view()).toMatchObject({ mode: "padOnly", free: null, pad: tonic("D") });
    expect(pad.stop).not.toHaveBeenCalled();
  });

  it("al terminar la canción se va con ella", () => {
    free(VERSE);
    stage.finish();
    expect(pad.stop).toHaveBeenLastCalledWith(5);
  });

  it("sin saber el tono, va sin pad", () => {
    const unknown = { ...song, key: "" };
    stage = new Stage(unknown, deck as unknown as Deck, pad as unknown as Pad, mix);
    playing(VERSE);
    stage.toggleFree();
    expect(deck.lowerBand).toHaveBeenLastCalledWith(true, 4);
    expect(pad.play).not.toHaveBeenCalled();
  });

  it("solo con la canción andando", () => {
    stage.toggleFree();
    stopped(VERSE);
    stage.toggleFree();
    now({ position: start(VERSE) + 9000, ending: true });
    stage.toggleFree();
    expect(deck.lowerBand).not.toHaveBeenCalled();
    expect(deck.repeat).not.toHaveBeenCalled();
  });
});

describe("el pad", () => {
  it("de rescate apaga la banda, y desde ahí se vuelve tocando una parte", () => {
    playing(VERSE);
    stage.padOnly();
    expect(pad.play).toHaveBeenCalledWith(tonic("D"));
    expect(deck.stop).toHaveBeenCalledWith(1.5, false);
    stopped(VERSE);
    expect(stage.view().mode).toBe("padOnly");
    stage.goTo(CHORUS);
    expect(deck.enter).toHaveBeenLastCalledWith(start(CHORUS), 4, false);
    // Acompaña la cuenta y se va cuando entró la banda.
    expect(pad.stop).toHaveBeenLastCalledWith(3, COUNT);
  });

  it("no hace falta esperar a que la banda termine de apagarse para volver a entrar", () => {
    playing(VERSE);
    stage.padOnly();
    now({ position: start(VERSE) + 9000, ending: true });
    stage.goTo(CHORUS);
    expect(deck.enter).toHaveBeenLastCalledWith(start(CHORUS), 4, false);
    expect(deck.jump).not.toHaveBeenCalled();
    expect(stage.view()).toMatchObject({ mode: "countIn", section: CHORUS, countdown: 4 });
  });

  it("si se perdieron en una parte que se repetía, al volver a entrar se repite", () => {
    playing(VERSE, { looping: VERSE });
    stage.padOnly();
    stopped(VERSE, { looping: VERSE });
    stage.start();
    expect(deck.enter).toHaveBeenLastCalledWith(start(VERSE), 4, false);
    expect(deck.repeat).toHaveBeenLastCalledWith(VERSE);
  });

  it("en el rescate se oye siempre, aunque en la mezcla esté callado", () => {
    stage.setMix(change(mix, "pad", { muted: true }));
    expect(pad.setLevel).toHaveBeenLastCalledWith(0, STEREO);
    playing(VERSE);
    stage.padOnly();
    expect(pad.setLevel).toHaveBeenLastCalledWith(0.85 ** 2, STEREO);
    // Después, prendido a mano, vuelve a hacer lo que dice la mezcla.
    stopped(VERSE);
    stage.start();
    stage.togglePad(9);
    expect(pad.setLevel).toHaveBeenLastCalledWith(0, STEREO);
  });

  it("en el rescate va en el tono de la canción, aunque hubiera otro prendido", () => {
    stage.togglePad(7);
    stage.start();
    expect(pad.stop).not.toHaveBeenCalled();
    playing(VERSE);
    expect(stage.view()).toMatchObject({ mode: "playing", pad: 7 });
    stage.padOnly();
    expect(pad.note).toBe(tonic("D"));
    stopped(VERSE);
    // Como lo había prendido a mano, sigue cuando vuelve la banda.
    stage.goTo(CHORUS);
    expect(pad.stop).not.toHaveBeenCalled();
  });

  it("con todo parado es solo un colchón: tocar una parte no hace entrar a la banda", () => {
    stopped(VERSE);
    stage.padOnly();
    expect(deck.stop).not.toHaveBeenCalled();
    expect(stage.view()).toMatchObject({ mode: "paused", pad: tonic("D") });
    stage.goTo(CHORUS);
    expect(deck.enter).not.toHaveBeenCalled();
    // Y se va solo cuando la banda entra.
    stage.start();
    expect(pad.stop).toHaveBeenLastCalledWith(3, COUNT);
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
    playing(VERSE);
    stage.padOnly();
    stopped(VERSE);
    stage.silencePad();
    expect(stage.view().mode).toBe("paused");
    stage.goTo(CHORUS);
    expect(deck.enter).not.toHaveBeenCalled();
  });
});

describe("si el equipo frena el sonido", () => {
  it("queda en pausa y lo dice: al volver, la pista no aparece por cualquier lado", () => {
    playing(VERSE);
    stage.view();
    deck.context.state = "interrupted";
    // Un aviso corto no molesta a nadie.
    vi.advanceTimersByTime(700);
    expect(stage.view().asleep).toBe(false);
    vi.advanceTimersByTime(700);
    expect(stage.view().asleep).toBe(true);
    stage.view();
    expect(deck.stop.mock.calls).toEqual([[0, false]]);
    stage.wake();
    expect(deck.context.resume).toHaveBeenCalledTimes(1);
    deck.context.state = "running";
    stopped(VERSE);
    expect(stage.view()).toMatchObject({ asleep: false, mode: "paused" });
  });
});

describe("el pedal derecho", () => {
  it("empieza, sigue y vuelve a entrar", () => {
    stage.advance();
    expect(deck.enter).toHaveBeenLastCalledWith(0, 4, false);
    playing(VERSE);
    stage.advance();
    expect(deck.jump).toHaveBeenLastCalledWith(start(CHORUS), "bar");
    stage.padOnly();
    stopped(CHORUS);
    stage.advance();
    expect(deck.enter).toHaveBeenLastCalledWith(start(CHORUS), 4, false);
  });
});

describe("el click", () => {
  const wood = { ...PLAIN, sound: "wood", split: 2 } as const;

  it("arranca como se lo dejó, sin hacerse oír", () => {
    new Stage(song, deck as unknown as Deck, pad as unknown as Pad, mix, wood);
    const { count: _, ...marking } = wood;
    expect(deck.setMarking.mock.calls).toEqual([[marking]]);
    expect(deck.tryClick).not.toHaveBeenCalled();
  });

  it("con todo parado se lo oye al elegirlo, y sonando se cambia sin más", () => {
    stage.setClick(wood);
    expect(deck.setMarking).toHaveBeenCalledTimes(1);
    expect(deck.tryClick).toHaveBeenCalledTimes(1);
    playing(VERSE);
    stage.setClick({ ...wood, accent: false });
    expect(deck.setMarking).toHaveBeenCalledTimes(2);
    expect(deck.tryClick).toHaveBeenCalledTimes(1);
  });

  it("cambiar la cuenta no hace sonar nada", () => {
    stage.setClick({ ...PLAIN, count: 2 });
    expect(deck.setMarking).not.toHaveBeenCalled();
    expect(deck.tryClick).not.toHaveBeenCalled();
  });
});

describe("la mezcla", () => {
  it("al cargar le llega entera al motor, y avisa cuáles son guías", () => {
    const again = new Stage(song, deck as unknown as Deck, pad as unknown as Pad, mix);
    expect(again.view().section).toBe(INTRO);
    expect(deck.setGuide.mock.calls).toEqual([[0]]);
    expect(deck.setStem).toHaveBeenCalledTimes(song.stems.length);
    expect(deck.setClick).toHaveBeenCalledWith(0.85 ** 2, STEREO);
    expect(deck.setMaster).toHaveBeenCalledWith(1, 1);
  });

  it("con el click aparte, el volumen general baja solo la banda", () => {
    stage.setMix({ ...mix, master: 0.5 });
    expect(deck.setMaster).toHaveBeenLastCalledWith(0.25, 0.25);
    stage.setMix(setClickApart({ ...mix, master: 0.5 }, true));
    expect(deck.setMaster).toHaveBeenLastCalledWith(0.25, 1);
  });

  it("después solo viaja lo que cambió", () => {
    stage.setMix(change(mix, "drums", { level: 0.5, route: LEFT }));
    expect(deck.setStem.mock.calls).toEqual([1, 2, 3, 4, 5].map((stem) => [stem, 0.25, LEFT]));
    expect(deck.setClick).not.toHaveBeenCalled();
    expect(deck.setMaster).not.toHaveBeenCalled();
    expect(pad.setLevel).not.toHaveBeenCalled();
  });

  it("los medidores muestran cada canal, y el pad solo del lado por el que sale", () => {
    const sides = (id: string) => {
      const channel = mix.groups.find((group) => group.id === id) as Channel;
      return [stage.level(channel, 0), stage.level(channel, 1)];
    };
    // Son las pistas de la 1 a la 5.
    expect(sides("drums")).toEqual([0.04, 0.05]);
    expect(sides("click")).toEqual([0.1, 0.05]);
    expect(sides("pad")).toEqual([0.6, 0.6]);
    expect([stage.outputLevel(0), stage.outputLevel(1)]).toEqual([0.6, 0.6]);
    stage.setMix(change(mix, "pad", { route: RIGHT }));
    expect(sides("pad")).toEqual([0, 0.6]);
    expect([stage.outputLevel(0), stage.outputLevel(1)]).toEqual([0.2, 0.6]);
  });
});
