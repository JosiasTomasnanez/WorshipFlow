import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { type Deck, LEFT, RIGHT, STEREO } from "../audio/deck";
import type { Pad } from "../audio/pad";
import type { Status } from "../audio/protocol";
import { arrange, type Item, recorded } from "../song/arrangement";
import { demoSong, type Section } from "../song/demo";
import { tonic } from "../song/key";
import { PLAIN } from "./click";
import { type Channel, change, freshMix, type Mix, setClickApart, withVoice } from "./mix";
import { NO_PAD, type PadPlan } from "./pad-plan";
import { Stage } from "./stage";

const song = demoSong("full");
const mix = freshMix(song);
const BEAT = 31_500;
const BAR = BEAT * 4;
const [INTRO, VERSE, CHORUS] = [0, 1, 2];
const LAST = song.sections.length - 1;
/** La que se está tocando, si es otra. */
let other = song;
const start = (section: number) => other.sections[section]?.start as number;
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
  forget: vi.fn(),
  schedule: vi.fn(),
  runUp: 0.01,
  repeat: vi.fn(),
  cancelJump: vi.fn(),
  lowerBand: vi.fn(),
  setRole: vi.fn(),
  setMaster: vi.fn(),
  setStem: vi.fn(),
  followScenes: vi.fn(),
  setCounting: vi.fn(),
  setSwell: vi.fn(),
  setClick: vi.fn(),
  setVoice: vi.fn(),
  setMarking: vi.fn(),
  setStrokes: vi.fn(),
  tryClick: vi.fn(),
  returnBand: vi.fn(),
  status: () => current,
  heardTime: () => current.time,
  heardPosition: () => current.position,
  outputLevel: (side: number) => [0.2, 0.3][side],
  clickLevel: (side: number) => [0.1, 0.05][side],
  voiceLevel: (side: number) => [0.02, 0][side],
  /** Las pares suenan más de un lado y las impares del otro. */
  stemLevel: (stem: number, side: number) => (stem % 2 === side ? stem / 100 : 0),
};
/** Recuerda la nota y por qué suena, igual que el de verdad. */
const pad = {
  held: false,
  auto: false,
  loud: false,
  note: null as number | null,
  play: vi.fn((note: number, _attack?: number) => {
    Object.assign(pad, { note, auto: false });
  }),
  stop: vi.fn((_release?: number, _delay?: number) => {
    Object.assign(pad, { note: null, auto: false });
  }),
  sound: "warm",
  renew: vi.fn(),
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
/** Parada adentro de una parte. Por donde quedó es por donde se vuelve a entrar. */
const stopped = (section: number, changes: Partial<Status> = {}) => {
  const position = start(section) + 9000;
  now({ phase: "stopped", position, entry: position, ...changes });
};

beforeEach(() => {
  vi.useFakeTimers();
  other = song;
  now({ phase: "stopped" });
  Object.assign(pad, { note: null, held: false, auto: false, loud: false });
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

  it("si ya eligió otra parte, «ya» es para esa: no viene de antes", () => {
    playing(VERSE);
    now({ position: start(CHORUS) + 2000 });
    stage.view();
    stage.goTo(INTRO);
    now({ position: start(CHORUS) + 4000, pending: waitingFor(INTRO) });
    vi.advanceTimersByTime(300);
    stage.advance();
    expect(deck.jump).toHaveBeenLastCalledWith(start(INTRO), "bar");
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

/** La canción en otro orden, abierta y con todo parado. */
const inOrder = (order: Item[], plan: Partial<PadPlan> = {}, own = mix) => {
  other = arrange(song, { parts: recorded(song).parts, order });
  now({ phase: "stopped" });
  const decks = [deck as unknown as Deck, pad as unknown as Pad] as const;
  stage = new Stage(other, ...decks, own, PLAIN, { ...NO_PAD, ...plan });
  stage.view();
  vi.advanceTimersByTime(1000);
  vi.clearAllMocks();
};
/** Lo que contesta el motor cuando ya empezó esa parte. */
const inside = (section: number) =>
  playing(0, { position: (other.sections[section] as Section).start + BAR + 100 });

describe("el pad que entra o se va con una parte", () => {
  const withPad = (pad: boolean) => ({ part: VERSE, scene: { pad } });

  it("entra al llegar, y al salir se va", () => {
    inOrder([VERSE, withPad(true), VERSE]);
    inside(0);
    expect(pad.play).not.toHaveBeenCalled();
    inside(1);
    expect(stage.view().pad).toBe(tonic("D"));
    inside(2);
    expect(stage.view().pad).toBeNull();
  });

  it("si acompaña toda la canción, en esa parte se calla y después vuelve", () => {
    inOrder([VERSE, withPad(false), VERSE], { along: true });
    inside(0);
    expect(stage.view().pad).toBe(tonic("D"));
    inside(1);
    expect(stage.view().pad).toBeNull();
    inside(2);
    expect(stage.view().pad).toBe(tonic("D"));
  });

  it("si cambia desde un compás, hasta ahí sigue como en la de antes", () => {
    const later = { part: VERSE, scene: { pad: true, from: 4 } };
    inOrder([VERSE, later, VERSE]);
    const at = (section: number, bar: number) =>
      playing(0, { position: (other.sections[section] as Section).start + bar * BAR + 100 });
    at(1, 2);
    expect(stage.view().pad).toBeNull();
    at(1, 4);
    expect(stage.view().pad).toBe(tonic("D"));
    at(2, 1);
    expect(stage.view().pad).toBeNull();
    // Y al revés: el que venía sonando sigue hasta que toque callarse.
    inOrder([withPad(true), { part: VERSE, scene: { pad: false, from: 4 } }]);
    at(1, 2);
    expect(stage.view().pad).toBe(tonic("D"));
    at(1, 4);
    expect(stage.view().pad).toBeNull();
  });

  it("lo que se hace a mano manda, y con los cambios apagados no pasa nada", () => {
    inOrder([VERSE, withPad(true)]);
    inside(1);
    stage.silencePad();
    inside(1);
    expect(stage.view().pad).toBeNull();
    inOrder([VERSE, withPad(true)], {}, { ...mix, scenes: false });
    inside(1);
    expect(stage.view().pad).toBeNull();
  });

  it("si se entra por esa parte, el que ya venía sonando no se corta", () => {
    inOrder([VERSE, withPad(true)]);
    stage.togglePad(tonic("D") as number);
    Object.assign(pad, { held: false });
    pad.stop.mockClear();
    stage.goTo(1);
    stage.start();
    expect(pad.stop).not.toHaveBeenCalled();
  });
});

describe("dos toques más rápidos que el motor", () => {
  it("elegir una parte y empezar entra por esa", () => {
    stage.goTo(CHORUS);
    // El motor todavía dice que está en el principio.
    expect(stage.view()).toMatchObject({ mode: "waiting", section: CHORUS });
    stage.start();
    expect(deck.enter).toHaveBeenLastCalledWith(start(CHORUS), 4, false);
  });

  it("solo pad y elegir una parte: vuelve contando, y no salta con la banda", () => {
    playing(CHORUS);
    stage.padOnly();
    expect(stage.view().mode).toBe("padOnly");
    stage.goTo(VERSE);
    expect(deck.enter).toHaveBeenLastCalledWith(start(VERSE), 4, false);
    expect(deck.jump).not.toHaveBeenCalled();
  });

  it("si el motor no hace caso, enseguida se ve lo que pasa de verdad", () => {
    stage.goTo(CHORUS);
    vi.advanceTimersByTime(250);
    expect(stage.view().section).toBe(0);
  });

  it("en un equipo que prepara más sonido tarda más en contestar, y se lo espera", () => {
    Object.assign(deck.context, { baseLatency: 0.2 });
    stage.goTo(CHORUS);
    vi.advanceTimersByTime(250);
    expect(stage.view().section).toBe(CHORUS);
    vi.advanceTimersByTime(200);
    expect(stage.view().section).toBe(0);
    Object.assign(deck.context, { baseLatency: 0 });
  });
});

/** Por dónde se entra a una parte sin final cuando no se viene de la anterior. */
const again = (section: number) => other.timeline.sections[section]?.again as number;

describe("una parte sin final", () => {
  // Verso, click, coro, pad, coro, y los dos al final.
  const [FIRST, CLICK, SECOND, PAD, THIRD, BOTH] = [0, 1, 2, 3, 4, 5];
  beforeEach(() => inOrder([VERSE, "click", CHORUS, "pad", CHORUS, "both"]));

  it("a la que sigue se llega con el final de la de antes, y desde otro lado directo", () => {
    expect(again(CLICK)).toBeGreaterThan(start(CLICK));
    playing(FIRST);
    stage.advance();
    expect(deck.jump).toHaveBeenLastCalledWith(start(CLICK), "bar");
    playing(SECOND);
    stage.goTo(CLICK);
    expect(deck.jump).toHaveBeenLastCalledWith(again(CLICK), "sectionEnd");
    stage.step(-1);
    expect(deck.jump).toHaveBeenLastCalledWith(again(CLICK), "bar");
  });

  it("se puede empezar por ella, sin cuenta: no hay banda que tenga que entrar", () => {
    stage.goTo(PAD);
    expect(deck.jump).toHaveBeenLastCalledWith(again(PAD), "now");
    stopped(PAD);
    stage.advance();
    expect(deck.enter).toHaveBeenLastCalledWith(again(PAD), 0, false);
    expect(stage.view()).toMatchObject({ mode: "playing", section: PAD, beat: -1 });
  });

  it("del click se sale en el compás que viene, por donde se quiera", () => {
    playing(CLICK);
    stage.advance();
    expect(deck.jump).toHaveBeenLastCalledWith(start(SECOND), "bar");
    stage.goTo(THIRD);
    expect(deck.jump).toHaveBeenLastCalledWith(start(THIRD), "bar");
    expect(deck.enter).not.toHaveBeenCalled();
    // Tocar la misma no la empieza de nuevo.
    deck.jump.mockClear();
    stage.goTo(CLICK);
    expect(deck.jump).not.toHaveBeenCalled();
  });

  it("del pad solo se sale contando: sin click nadie sabe dónde cae el compás", () => {
    playing(PAD);
    stage.advance();
    expect(deck.enter).toHaveBeenLastCalledWith(start(THIRD), 4, false);
    expect(stage.view()).toMatchObject({ mode: "countIn", section: THIRD, countdown: 4 });
    // También si en esta canción no se cuenta.
    stage.setClick({ ...PLAIN, count: 0 });
    playing(PAD);
    stage.goTo(FIRST);
    expect(deck.enter).toHaveBeenLastCalledWith(start(FIRST), 4, false);
    // Y a otra sin final se pasa sin contar.
    playing(PAD);
    stage.goTo(BOTH);
    expect(deck.enter).toHaveBeenLastCalledWith(again(BOTH), 0, false);
  });

  it("si es la última, para adelante es terminar, y dos toques seguidos no se arrepienten", () => {
    playing(BOTH);
    stage.advance();
    expect(deck.stop.mock.calls).toEqual([[5, true]]);
    now({ position: start(BOTH) + BAR * 2, ending: true });
    stage.advance();
    expect(deck.keepGoing).not.toHaveBeenCalled();
    vi.advanceTimersByTime(700);
    stage.advance();
    expect(deck.keepGoing).toHaveBeenCalledTimes(1);
    expect(deck.jump).not.toHaveBeenCalled();
  });

  it("ya da vueltas sola y no tiene banda: lo demás no hace nada", () => {
    playing(CLICK, { looping: CLICK });
    stage.toggleRepeat();
    stage.again();
    stage.toggleBand();
    stage.toggleFree();
    for (const nothing of [deck.repeat, deck.jump, deck.lowerBand, deck.returnBand]) {
      expect(nothing).not.toHaveBeenCalled();
    }
    // Salvo que la banda venga baja de antes: ahí se puede subir, para la que sigue.
    playing(CLICK, { looping: CLICK, lowered: true });
    stage.toggleBand();
    expect(deck.lowerBand).toHaveBeenLastCalledWith(false, 2.5);
  });

  it("un toque para la de antes, que llega recién empezada, no la saltea", () => {
    playing(FIRST);
    now({ position: start(CLICK) + 2000 });
    stage.view();
    vi.advanceTimersByTime(100);
    stage.advance();
    expect(deck.jump).not.toHaveBeenCalled();
    // Lo mismo si se entró directo a la vuelta.
    playing(SECOND);
    now({ position: again(CLICK) + 2000, entry: again(CLICK) });
    stage.view();
    vi.advanceTimersByTime(100);
    stage.advance();
    expect(deck.jump).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1000);
    now({ position: again(CLICK) + BAR, entry: again(CLICK) });
    stage.advance();
    expect(deck.jump).toHaveBeenLastCalledWith(start(SECOND), "bar");
  });

  it("desde un momento espontáneo se va directo: el final de esa parte volvería de golpe", () => {
    playing(FIRST);
    stage.toggleFree();
    playing(FIRST, { looping: FIRST, lowered: true });
    stage.toggleFree();
    expect(deck.jump).toHaveBeenLastCalledWith(again(CLICK), "sectionEnd");
    expect(deck.repeat).toHaveBeenLastCalledWith(FIRST);
  });
});

describe("el pad que va solo", () => {
  const TONIC = tonic("D");
  /** Lo que sigue pasando sin que nadie toque nada. */
  const later = (milliseconds = 300) => {
    vi.advanceTimersByTime(milliseconds);
    stage.view();
  };

  it("entra en las partes que lo llevan, y se va al salir", () => {
    inOrder([VERSE, "pad", CHORUS, "click"]);
    playing(0);
    expect(pad.play).not.toHaveBeenCalled();
    playing(1);
    expect(pad.play.mock.calls).toEqual([[TONIC, undefined]]);
    expect(stage.view().pad).toBe(TONIC);
    // Al volver la banda acompaña la cuenta y se va.
    stage.advance();
    expect(pad.stop.mock.calls).toEqual([[3, COUNT]]);
    playing(2);
    playing(3);
    expect(pad.play).toHaveBeenCalledTimes(1);
  });

  it("de una parte con click y pad se sale en el compás, y ahí se va", () => {
    inOrder(["both", CHORUS]);
    playing(0);
    expect(pad.note).toBe(TONIC);
    stage.advance();
    expect(pad.stop).not.toHaveBeenCalled();
    playing(1);
    expect(pad.stop.mock.calls).toEqual([[3]]);
  });

  it("si es lo único que suena se oye siempre, aunque en la mezcla esté callado", () => {
    inOrder(["pad", "both", CHORUS], {}, change(mix, "pad", { muted: true }));
    playing(0);
    expect(pad.setLevel).toHaveBeenLastCalledWith(0.85 ** 2, STEREO);
    // Con el click ya hay otra cosa: manda la mezcla.
    playing(1);
    expect(pad.setLevel).toHaveBeenLastCalledWith(0, STEREO);
  });

  it("si lo apagan a mano no vuelve, hasta la próxima parte que lo lleve", () => {
    inOrder(["pad", CHORUS, "both"]);
    playing(0);
    stage.silencePad();
    later();
    later(2000);
    expect(pad.play).toHaveBeenCalledTimes(1);
    playing(1);
    playing(2);
    expect(pad.play).toHaveBeenCalledTimes(2);
  });

  it("si prendieron otro a mano, ese queda", () => {
    inOrder([VERSE, "pad", CHORUS]);
    stage.togglePad(9);
    playing(0);
    playing(1);
    playing(2);
    expect(pad.play.mock.calls).toEqual([[9]]);
    expect(pad.stop).not.toHaveBeenCalled();
  });

  it("acompaña toda la canción desde la cuenta, si se lo pide", () => {
    inOrder([VERSE, "click", CHORUS], { along: true });
    stage.start();
    now({ phase: "countIn", position: -BEAT * 3 });
    expect(pad.play).not.toHaveBeenCalled();
    later();
    expect(pad.play).toHaveBeenCalledTimes(1);
    for (const section of [0, 1, 2]) playing(section);
    expect(pad.stop).not.toHaveBeenCalled();
    // En la pausa se calla, y vuelve con la banda.
    stage.pause();
    stopped(2);
    later();
    expect(pad.stop.mock.calls).toEqual([[3]]);
    stage.resume();
    now({ phase: "countIn", position: start(2), entry: start(2) + BEAT });
    later();
    expect(pad.play).toHaveBeenCalledTimes(2);
  });

  it("al volver de un rescate es el mismo: no se corta para empezar de nuevo", () => {
    inOrder([VERSE, CHORUS], { along: true });
    playing(0);
    stage.padOnly();
    stopped(0);
    later();
    expect(stage.view().mode).toBe("padOnly");
    stage.goTo(1);
    playing(1);
    expect(pad.play).toHaveBeenCalledTimes(1);
    expect(pad.stop).not.toHaveBeenCalled();
    // Pero ya es de nuevo el que va solo: al terminar la canción se va.
    now({ phase: "stopped" });
    later();
    expect(pad.stop).toHaveBeenCalledTimes(1);
  });

  it("se lo puede cambiar tocando", () => {
    inOrder([VERSE, CHORUS]);
    playing(0);
    stage.setPadPlan({ along: true, after: false });
    later();
    expect(pad.note).toBe(TONIC);
    // Apagado a mano queda así, hasta que se lo pida de nuevo.
    stage.togglePad(TONIC as number);
    later();
    expect(pad.note).toBe(null);
    stage.setPadPlan({ along: true, after: true });
    later();
    expect(pad.note).toBe(TONIC);
    stage.setPadPlan(NO_PAD);
    later();
    expect(pad.note).toBe(null);
  });

  it("cambiarle el sonido se oye en el momento, y no prende el que apagaron a mano", () => {
    inOrder([VERSE, CHORUS], { along: true });
    playing(0);
    expect(pad.note).toBe(TONIC);
    stage.setPadPlan({ along: true, after: false, sound: "strings" });
    expect(pad.sound).toBe("strings");
    expect(pad.renew).toHaveBeenCalledTimes(1);
    stage.togglePad(TONIC as number);
    stage.setPadPlan({ along: true, after: false, sound: "choir" });
    later();
    expect(pad.note).toBe(null);
  });

  it("queda sonando al terminar, y se va cuando empieza otra vez", () => {
    inOrder([VERSE, CHORUS], { after: true });
    playing(1);
    stage.finish();
    now({ position: start(1) + BAR * 2, ending: true });
    later();
    // Entra mientras la banda se va.
    expect(pad.play.mock.calls).toEqual([[TONIC, 5]]);
    now({ phase: "stopped" });
    later();
    later(60_000);
    expect(stage.view()).toMatchObject({ mode: "waiting", pad: TONIC });
    expect(pad.stop).not.toHaveBeenCalled();
    stage.start();
    expect(pad.stop.mock.calls).toEqual([[3, COUNT]]);
  });

  it("también si la canción llega sola al final", () => {
    inOrder([VERSE, CHORUS], { after: true });
    playing(1);
    now({ position: (other.sections[1]?.end as number) + 500 });
    later();
    expect(pad.note).toBe(TONIC);
    now({ phase: "stopped" });
    later();
    expect(pad.note).toBe(TONIC);
  });

  it("si se arrepienten de terminar, se va", () => {
    inOrder([VERSE, CHORUS], { after: true });
    playing(1);
    stage.finish();
    now({ position: start(1) + BAR * 2, ending: true });
    later();
    stage.keepPlaying();
    now({ position: start(1) + BAR * 3 });
    later();
    expect(pad.stop.mock.calls).toEqual([[3]]);
    expect(pad.note).toBe(null);
  });

  it("sin el plan de quedarse, al terminar se apaga con la canción", () => {
    inOrder([VERSE, "both"], { along: true });
    playing(1);
    stage.finish();
    expect(pad.stop.mock.calls).toEqual([[5]]);
    now({ position: start(1) + BAR * 2, ending: true });
    later();
    expect(pad.play).toHaveBeenCalledTimes(1);
    // Y vuelve si se arrepienten.
    stage.keepPlaying();
    now({ position: start(1) + BAR * 3 });
    later();
    expect(pad.play).toHaveBeenCalledTimes(2);
  });

  it("escuchando cómo queda, no se queda sonando", () => {
    inOrder([VERSE, "pad", CHORUS], { after: true });
    stage.listen(start(1));
    playing(1);
    expect(pad.note).toBe(TONIC);
    playing(2);
    expect(pad.note).toBe(null);
    now({ position: (other.sections[2]?.end as number) + 500 });
    later();
    now({ phase: "stopped" });
    later();
    expect(pad.note).toBe(null);
  });

  it("al volver de un momento espontáneo sigue, si la parte lo lleva", () => {
    inOrder([VERSE, "both", CHORUS]);
    playing(0);
    stage.toggleFree();
    playing(0, { looping: 0, lowered: true });
    stage.goTo(1);
    playing(1);
    expect(stage.view()).toMatchObject({ free: null, pad: TONIC });
    expect(pad.play).toHaveBeenCalledTimes(1);
    expect(pad.stop).not.toHaveBeenCalled();
    playing(2);
    expect(pad.stop.mock.calls).toEqual([[3]]);
  });

  it("sin saber el tono, nada", () => {
    const unknown = { ...song, key: "" };
    other = arrange(unknown, { parts: recorded(unknown).parts, order: ["pad", VERSE] });
    const plan = { along: true, after: true };
    stage = new Stage(other, deck as unknown as Deck, pad as unknown as Pad, mix, PLAIN, plan);
    playing(0);
    later();
    playing(1);
    expect(pad.play).not.toHaveBeenCalled();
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
    const { sound, accent, every, split } = wood;
    expect(deck.setMarking.mock.calls).toEqual([[{ sound, accent, every, split }]]);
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

  it("cómo se entra se lo pide solo si cambió, y sin cuenta no hay debajo de qué subir", () => {
    expect([deck.setCounting.mock.calls, deck.setSwell.mock.calls]).toEqual([[], []]);
    stage.setClick({ ...PLAIN, swell: true, spoken: false });
    expect(deck.setCounting.mock.calls).toEqual([[false]]);
    expect(deck.setSwell.mock.calls).toEqual([[true]]);
    stage.setClick({ ...PLAIN, swell: true, spoken: false, count: 0 });
    expect(deck.setSwell).toHaveBeenLastCalledWith(false);
    expect(deck.setMarking).not.toHaveBeenCalled();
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
    expect(deck.setRole.mock.calls).toEqual([[0, "guide"]]);
    expect(deck.setStem).toHaveBeenCalledTimes(song.stems.length);
    expect(deck.setClick).toHaveBeenCalledWith(0.85 ** 2, STEREO);
    expect(deck.setVoice).toHaveBeenCalledWith(1, STEREO);
    expect(deck.setMaster).toHaveBeenCalledWith(1, 1);
  });

  it("la grabación original tampoco baja con la banda", () => {
    const stems = [...song.stems, { id: "mezcla", name: "Full Mix", kind: "reference" }];
    const both = { ...song, stems };
    new Stage(both, deck as unknown as Deck, pad as unknown as Pad, freshMix(both));
    expect(deck.setRole.mock.calls).toEqual([
      [0, "guide"],
      [song.stems.length, "guide"],
    ]);
  });

  it("la voz que trae la canción anuncia las partes, salvo que se elija la de la app", () => {
    const stems = [...song.stems, { id: "voz", name: "Voz", kind: "guide" }];
    const guided = { ...song, stems };
    const own = freshMix(guided);
    const at = song.stems.length;
    const other = new Stage(guided, deck as unknown as Deck, pad as unknown as Pad, own);
    expect(deck.setRole.mock.calls).toEqual([
      [0, "guide"],
      [at, "cues"],
    ]);
    const guide = (one: Mix) => one.groups.find(({ id }) => id === "guide") as Channel;
    // Se ve la que esté hablando: la grabada, o la de la app cuando esa se equivocaría.
    expect([other.level(guide(own), 0), other.level(guide(own), 1)]).toEqual([at / 100, 0]);
    vi.clearAllMocks();

    const app = withVoice(change(own, "guide", { level: 0.5, route: LEFT }), guided, "app");
    other.setMix(app);
    expect(deck.setRole).toHaveBeenCalledWith(at, "guide");
    expect(deck.setStem.mock.calls).toEqual([[at, 0, STEREO]]);
    expect(deck.setVoice.mock.calls).toEqual([[0.25, LEFT]]);
    expect([other.level(guide(app), 0), other.level(guide(app), 1)]).toEqual([0.02, 0]);
    // Mover otra perilla no se lo dice de nuevo.
    vi.clearAllMocks();
    other.setMix(change(app, "bass", { level: 0.5 }));
    expect([deck.setRole, deck.setVoice].flatMap(({ mock }) => mock.calls)).toEqual([]);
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

describe("al pasar de otra canción", () => {
  const inKey = (key: string, plan: PadPlan = NO_PAD) =>
    new Stage({ ...song, key }, deck as unknown as Deck, null, mix, PLAIN, plan);
  /** El pad que quedó de la anterior, que estaba en Re. */
  const left = (changes: Partial<typeof pad> = {}) => {
    Object.assign(pad, { note: 2, key: "D", ...changes });
    now({ phase: "stopped" });
  };
  const enter = (next: Stage) => {
    next.take(pad as unknown as Pad);
    next.start();
  };

  it("mientras espera no toca el pad, ni se prueba el click solo", () => {
    left();
    const next = inKey("G");
    next.setMix(change(mix, "pad", { level: 0.2 }));
    next.setClick({ ...PLAIN, sound: "wood" });
    next.view();
    expect(pad.setLevel).not.toHaveBeenCalled();
    expect(pad.stop).not.toHaveBeenCalled();
    expect(deck.tryClick).not.toHaveBeenCalled();
    // Al entrar, el pad ya va como dice su mezcla.
    next.take(pad as unknown as Pad);
    expect(pad.setLevel).toHaveBeenCalledWith(expect.closeTo(0.2 ** 2, 5), STEREO);
  });

  it("el pad que quedó pasa al tono de la que cuenta, y se va cuando entra la banda", () => {
    left();
    enter(inKey("G"));
    expect(pad.play).toHaveBeenCalledWith(7);
    expect(pad.stop).toHaveBeenLastCalledWith(3, expect.closeTo(COUNT, 5));
  });

  it("si están en el mismo tono, es el mismo pad: no se corta para volver a empezar", () => {
    left();
    enter(inKey("Dm"));
    expect(pad.play).not.toHaveBeenCalled();
    expect(pad.stop).toHaveBeenLastCalledWith(3, expect.closeTo(COUNT, 5));
  });

  it("suena con el de cada canción: el que viene de la otra cambia recién al empezar", () => {
    left({ held: true });
    const next = inKey("Dm", { ...NO_PAD, sound: "organ" });
    next.take(pad as unknown as Pad);
    expect(pad.sound).toBe("organ");
    expect(pad.renew).not.toHaveBeenCalled();
    next.start();
    expect(pad.renew).toHaveBeenCalledTimes(1);
    expect(pad.play).not.toHaveBeenCalled();
  });

  it("el que prendieron a mano queda, en el tono de la nueva", () => {
    left({ held: true });
    enter(inKey("G"));
    expect(pad.play).toHaveBeenCalledWith(7);
    expect(pad.stop).not.toHaveBeenCalled();
    expect(pad.held).toBe(true);
  });

  it("el que eligieron con la nueva ya en pantalla no se cambia", () => {
    left();
    const next = inKey("G");
    next.take(pad as unknown as Pad);
    next.togglePad(9);
    pad.play.mockClear();
    next.start();
    expect(pad.play).not.toHaveBeenCalled();
    expect(pad.note).toBe(9);
  });

  it("si la nueva lleva pad en toda la canción, sigue con el suyo", () => {
    left();
    enter(inKey("G", { along: true, after: false }));
    expect(pad.play).toHaveBeenCalledWith(7);
    expect(pad.stop).not.toHaveBeenCalled();
    expect(pad.auto).toBe(true);
  });

  it("sin saber el tono de la nueva, o sin cuenta, se va antes de chocar con la banda", () => {
    left();
    enter(inKey(""));
    expect(pad.stop).toHaveBeenLastCalledWith(1);
    left();
    const next = inKey("G");
    next.setClick({ ...PLAIN, count: 0 });
    enter(next);
    expect(pad.play).not.toHaveBeenCalled();
    expect(pad.stop).toHaveBeenLastCalledWith(1);
  });

  it("si cambió sola, el toque que venía en camino era para la otra", () => {
    const endless = arrange(song, { parts: recorded(song).parts, order: ["click", VERSE as Item] });
    other = endless;
    const next = new Stage(endless, deck as unknown as Deck, null, mix);
    now({ position: 100 });
    next.take(pad as unknown as Pad, true);
    next.advance();
    expect(deck.jump).not.toHaveBeenCalled();
    vi.advanceTimersByTime(700);
    now({ position: BAR });
    next.advance();
    expect(deck.jump).toHaveBeenCalled();
  });

  it("espera parada justo en su principio, y dice cuándo puede entrar", () => {
    const next = inKey("G");
    now({ phase: "stopped", position: start(VERSE) });
    expect(next.poised()).toBe(false);
    expect(deck.jump).toHaveBeenCalledWith(start(INTRO), "now");
    now({ phase: "stopped", position: start(INTRO), ready: false });
    expect(next.poised()).toBe(false);
    now({ phase: "stopped", position: start(INTRO) });
    expect(next.poised()).toBe(true);
    now({ position: start(INTRO) });
    expect(next.poised()).toBe(false);
  });
});

describe("tomar la posta de otro equipo", () => {
  const FRAME = start(CHORUS) + BAR;

  it("queda parada en ese compás, y dice cuándo puede entrar", () => {
    expect(stage.cue(FRAME)).toBe(false);
    expect(deck.jump).toHaveBeenCalledWith(FRAME, "now");
    stopped(CHORUS, { position: FRAME, ready: false });
    expect(stage.cue(FRAME)).toBe(false);
    stopped(CHORUS, { position: FRAME });
    expect(stage.cue(FRAME)).toBe(true);
    expect(deck.jump).toHaveBeenCalledTimes(1);
    // Con algo sonando acá, no se toca nada.
    playing(CHORUS);
    expect(stage.cue(FRAME)).toBe(false);
    expect(deck.jump).toHaveBeenCalledTimes(1);
  });

  it("entra a la hora en que el otro llega ahí, y sigue en lo mismo", () => {
    stopped(CHORUS, { position: FRAME, time: 20 });
    const pending = { target: start(VERSE), lead: BAR * 7 - 1, looped: false };
    stage.join(FRAME, 1.5, { ...current, pending, looping: null, lowered: true });
    const asked = deck.schedule.mock.calls;
    expect(asked.map(([, command]) => command)).toEqual([
      { type: "enter", target: FRAME, countIn: 0, keep: false },
      { type: "band", lowered: true, fade: 0 },
      { type: "jump", target: start(VERSE), when: "sectionEnd" },
    ]);
    // El motor arranca un poco antes de lo que se oye.
    for (const [at] of asked) expect(at).toBeCloseTo(21.49);
    // La vuelta que da el otro también la da este.
    vi.clearAllMocks();
    stage.join(FRAME, 1.5, { ...current, pending: null, looping: CHORUS, lowered: false });
    expect(deck.schedule.mock.calls.map(([, command]) => command)).toEqual([
      { type: "enter", target: FRAME, countIn: 0, keep: false },
      { type: "loop", section: CHORUS },
    ]);
  });
});
