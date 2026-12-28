/** Pasar de una canción a otra, con los motores de verdad y un solo reloj. */
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { Deck } from "../audio/deck";
import type { Command } from "../audio/protocol";
import { BLOCK, Mail, type MemoryFile, Rig, RUN_UP, renderDemo } from "../audio/rig";
import { arrange, type Item, recorded } from "../song/arrangement";
import { demoSong, type Song } from "../song/demo";
import { momentSong } from "../song/moment";
import type { Pass } from "../song/setlist";
import { PLAIN } from "./click";
import { change, savedMix, saveMix, setClickApart } from "./mix";
import type { LoadDeck } from "./opened";
import { NO_PAD, savedPadPlan, savePadPlan } from "./pad-plan";
import { type Act, Program } from "./program";
import type { Sound } from "./sound";
import type { Stage } from "./stage";

const store = new Map<string, string>();
vi.stubGlobal("localStorage", {
  getItem: (key: string) => store.get(key) ?? null,
  setItem: (key: string, value: string) => store.set(key, value),
  removeItem: (key: string) => store.delete(key),
});

/** Prende el código de tiempo. Sale por donde sale la banda: acá hay dos canales, y sin banda queda solo. */
let lit = false;
vi.mock("./timecode", () => ({
  codeChannel: () => null,
  codeFor: (_: number, hour: number | undefined) =>
    lit && hour !== undefined ? { channel: 1, pace: "30", gain: 0.3, hour } : null,
}));

const short = demoSong("short");
const [INTRO, VERSE, CHORUS, FINAL] = [0, 1, 2, 3] as const;
const BAR = (60 * 4) / short.tempo;
const BEAT = BAR / 4;
/** Un cuadro y medio: los golpes caen entre dos, y el motor va al más cercano. */
const EXACT = 1.5 / 44_100;

/** Con dos instrumentos alcanza, y las pruebas van mucho más rápido. */
const PLAYED = [6, 9];
const band: Song = {
  ...short,
  stems: short.stems.filter((_, stem) => PLAYED.includes(stem)),
};
let files: MemoryFile[];
beforeAll(() => {
  files = PLAYED.map((stem) => renderDemo(stem, short.timeline.length));
}, 30_000);

/** Qué hora es, en segundos. */
let now = 0;

/** Una salida de audio: acá es un reloj, y las canciones que suenan por ella. */
class Output {
  readonly sampleRate: number;
  readonly baseLatency = 0;
  state = "running";
  currentTime = 0;
  readonly tables = new Set<Table>();
  readonly #since = now;

  constructor(sampleRate: number) {
    this.sampleRate = sampleRate;
  }

  async resume() {}

  getOutputTimestamp() {
    return {
      contextTime: this.currentTime,
      performanceTime: (this.#since + this.currentTime) * 1000,
    };
  }

  advance() {
    const step = BLOCK / this.sampleRate;
    while (this.#since + this.currentTime + step < now + 1e-9) {
      for (const table of this.tables) table.block();
      this.currentTime += step;
    }
  }

  /** El mismo instante, en la hora de afuera. */
  outside = (time: number) => this.#since + time;
}

/** Una canción abierta, que se acuerda de lo que sonó. Las órdenes tardan en llegar, como en la app. */
class Table extends Deck {
  readonly song: Song;
  readonly rig: Rig;
  /** Lo más fuerte de cada bloque. El click va de un lado y la banda del otro. */
  readonly heard: { at: number; click: number; band: number }[] = [];
  readonly #output: Output;
  readonly #mail = new Mail();
  readonly #port: MessagePort;

  constructor(output: Output, song: Song, files: MemoryFile[]) {
    const time = output.currentTime - (2 * BLOCK) / output.sampleRate;
    const rig = new Rig(files, song, { time });
    super(output as unknown as AudioContext, song.timeline, rig.buffers);
    this.song = song;
    this.rig = rig;
    this.#output = output;
    const [port, engine] = this.#mail.channel();
    engine.onmessage = ({ data }: { data: { command: Command; at?: number } }) =>
      rig.engine.run(data.command, data.at);
    this.#port = port;
    output.tables.add(this);
  }

  protected send(command: Command, at?: number) {
    this.#port.postMessage({ command, at });
  }

  block() {
    const at = this.#output.outside(this.#output.currentTime);
    this.#mail.deliver();
    const [click, band] = this.rig.blocks(1);
    this.heard.push({ at, click, band });
  }

  get open() {
    return this.#output.tables.has(this);
  }

  close() {
    this.#output.tables.delete(this);
  }

  /** Cuándo cae ese cuadro, en la hora de afuera. */
  when(frame: number) {
    return this.#output.outside(this.timeOf(frame));
  }

  /** Cuándo termina su última parte. */
  get end() {
    return this.when(this.song.sections.at(-1)?.end as number);
  }

  /** Cuándo cae su primer compás. */
  get entrance() {
    return this.when(this.song.sections[0]?.start as number);
  }

  /** Lo más fuerte que sonó entre dos momentos. */
  loudest(what: "click" | "band", from = 0, to = Number.POSITIVE_INFINITY) {
    const inside = this.heard.filter(({ at }) => at >= from && at < to);
    return inside.reduce((most, block) => Math.max(most, block[what]), 0);
  }

  /** Cuándo empezó cada golpe del click. */
  get ticks() {
    return this.heard.flatMap(({ at, click }, index) => {
      const before = this.heard.slice(Math.max(0, index - 40), index);
      return click > 0.1 && before.every((block) => block.click <= 0.1) ? at : [];
    });
  }
}

const pad = {
  ...{ held: false, auto: false, loud: false, key: "", note: null as number | null },
  play: vi.fn((note: number, _attack?: number) => {
    Object.assign(pad, { note, auto: false });
  }),
  stop: vi.fn((_release?: number, _delay?: number) => {
    Object.assign(pad, { note: null, auto: false });
  }),
  setLevel: vi.fn(),
  level: () => 0,
  follow: vi.fn(),
};

let outputs: Map<number, Output>;
let program: Program;
/** Todas las que se abrieron, en orden. */
let tables: Table[];
/** Lo que tarda en abrirse una canción, si no es enseguida. */
let slow: Record<string, Promise<void>>;
/** Las que no se pueden abrir. */
let broken: Set<string>;

const output = (sampleRate: number) => {
  const found = outputs.get(sampleRate) ?? new Output(sampleRate);
  outputs.set(sampleRate, found);
  return found;
};

const load: LoadDeck = async (context, song) => {
  await slow[song.id];
  if (broken.has(song.id)) throw new Error("no se pudo leer");
  const table = new Table(context as unknown as Output, song, song.stems.length > 0 ? files : []);
  tables.push(table);
  return table;
};

const beforeAnother = () => {
  lit = false;
  store.clear();
  saveMix(band, setClickApart(savedMix(band), true));
  now = 10;
  vi.spyOn(performance, "now").mockImplementation(() => now * 1000);
  [outputs, tables, slow, broken] = [new Map(), [], {}, new Set()];
  Object.assign(pad, { held: false, auto: false, loud: false, key: "", note: null });
  vi.clearAllMocks();
  const sound = { pad, output, wake() {}, close: vi.fn() };
  program = new Program(() => sound as unknown as Sound);
};
beforeEach(beforeAnother);

/** Un pedazo del himno, como si fuera otra canción. Con `early`, sus partes se adelantan esos golpes. */
const act = (id: string, order: readonly Item[], pass: Pass = "wait", { early = 0 } = {}): Act => {
  const song = { ...band, id };
  const parts = recorded(song).parts.map((part) => ({ ...part, early: part.bar > 0 ? early : 0 }));
  return { song: arrange(song, { parts, order }), load, pass };
};

const between = (what: "click" | "pad" | "both", sampleRate = 44_100): Act => ({
  song: momentSong(
    { title: "Oración", moment: { what, key: "D", tempo: 84, beatsPerBar: 4, beatUnit: 4 } },
    sampleRate,
  ),
  ...{ load, pass: "go" },
});

/** Cada cuántos bloques mira la pantalla. */
const SCREEN = 6;
/** Con otra app adelante, el navegador deja mirar una vez por segundo. */
const HIDDEN = Math.round(44_100 / BLOCK);

/** Pasa el tiempo. */
async function pass(seconds: number, until = () => false, every = SCREEN) {
  const last = now + seconds;
  for (let block = 0; now < last && !until(); block++) {
    now += BLOCK / 44_100;
    for (const output of outputs.values()) output.advance();
    if (block % every === 0) {
      program.tick();
      await Promise.resolve();
    }
  }
}

const settle = async () => {
  for (let turn = 0; turn < 20; turn++) await Promise.resolve();
};

let list: readonly (Act | null)[];
const songAt = (index: number) => (list[index] as Act).song;
/** La que está en escena. */
const here = () => program.opened(songAt(program.at))?.stage as Stage;
/** La última vez que se abrió esa canción. */
const table = (id: string) => tables.findLast(({ song }) => song.id === id) as Table;
const open = () => tables.filter((one) => one.open).map(({ song }) => song.id);

/** La primera de la lista en escena y lista para empezar, y la que sigue también abierta. */
async function ready(...acts: (Act | null)[]) {
  list = acts;
  program.setList(acts);
  const { song, load, hour } = acts[0] as Act;
  program.perform(song, load, () => ({
    hour,
    mix: savedMix(song),
    ...{ click: PLAIN, padPlan: savedPadPlan(song) },
  }));
  program.open();
  await settle();
  await pass(0.3);
}

/** Lo mismo, y ya sonando desde hace un ratito. */
async function playing(...acts: (Act | null)[]) {
  await ready(...acts);
  here().start();
  await pass(here().opening(false) > 0 ? BAR + 0.5 : 0.5);
  expect(here().view().mode).toBe("playing");
}

/** Hasta que la pantalla pase a otra. */
const turned = async (seconds = 40) => {
  const { turns } = program;
  await pass(seconds, () => program.turns > turns);
  expect(program.turns).toBe(turns + 1);
};

/** Los golpes de todas, en orden. */
const ticks = (from = 0) =>
  tables
    .flatMap((one) => one.ticks)
    .filter((at) => at >= from)
    .sort((one, other) => one - other);

/** El pulso sigue igual, sin que falte un golpe ni se encimen los de dos canciones. */
function steady(from = 0) {
  const all = ticks(from);
  expect(all.length).toBeGreaterThan(3);
  for (const [index, at] of all.slice(1).entries()) {
    expect(at - (all[index] as number)).toBeCloseTo(BEAT, 2);
  }
}

const whole = () =>
  expect(tables.map(({ rig }) => rig.engineStatus().dropouts)).toEqual(tables.map(() => 0));

describe("cómo se pasa a la que sigue", () => {
  it("«Sigue sola»: cuenta sobre lo que queda en el aire, y entra cuando ya no suena nada", async () => {
    await playing(act("una", [FINAL], "go"), act("otra", [VERSE]));
    const { end } = table("una");
    await turned();
    // La pantalla cambia cuando se oye la cuenta de la otra, y no antes.
    expect(program.at).toBe(1);
    expect(now).toBeGreaterThanOrEqual(end);
    expect(now - end).toBeLessThan(0.05);
    expect(here().view()).toMatchObject({ mode: "countIn", countdown: 4 });
    await pass(BAR + 1);
    const { entrance } = table("otra");
    expect(entrance).toBeCloseTo(end + BAR, 3);
    steady();
    expect(table("una").loudest("band", entrance)).toBeLessThan(0.02);
    expect(table("otra").loudest("band", entrance)).toBeGreaterThan(0.05);
    whole();
  });

  it("«Pegada»: la otra entra justo en el compás, sin cuenta", async () => {
    await playing(act("una", [INTRO], "join"), act("otra", [VERSE]));
    const { end } = table("una");
    await turned();
    expect(now - end).toBeLessThan(0.05);
    expect(here().view()).toMatchObject({ mode: "playing", section: 0, bar: 0 });
    await pass(1);
    expect(Math.abs(table("otra").entrance - end)).toBeLessThan(EXACT);
    steady();
    whole();
  });

  it("«Pegada», si la otra se adelanta: se la oye antes, pero los golpes son de la primera", async () => {
    await playing(act("una", [INTRO], "join"), act("otra", [CHORUS], "wait", { early: 2 }));
    const { end } = table("una");
    await turned();
    // La pantalla ya es la de la otra: es lo que hay que leer para entrar.
    const entering = end - 2 * BEAT;
    expect(now).toBeGreaterThanOrEqual(entering - RUN_UP / 44_100);
    expect(now).toBeLessThan(entering + 0.05);
    await pass(3);
    expect(Math.abs(table("otra").entrance - end)).toBeLessThan(EXACT);
    steady();
    expect(table("otra").loudest("click", 0, end - 0.02)).toBe(0);
    whole();
  });

  it("«Fundido»: el final se va apagando mientras cuenta la otra, que entra en el compás", async () => {
    await playing(act("una", [INTRO], "blend"), act("otra", [VERSE]));
    const una = table("una");
    const { end } = una;
    await turned();
    expect(Math.abs(now - (end - BAR))).toBeLessThan(0.05);
    expect(here().view()).toMatchObject({ mode: "countIn", countdown: 4 });
    await pass(BAR + 1);
    expect(Math.abs(table("otra").entrance - end)).toBeLessThan(EXACT);
    steady();
    expect(una.loudest("click", end - BAR + 0.02)).toBe(0);
    const [before, middle, last] = [
      una.loudest("band", end - 2 * BAR, end - BAR),
      una.loudest("band", end - BAR, end - BAR / 2),
      una.loudest("band", end - BAR / 8),
    ];
    expect(middle).toBeGreaterThan(before * 0.3);
    expect(last).toBeLessThan(before * 0.2);
    expect(una.loudest("band", end + 0.02)).toBe(0);
    whole();
  });

  it("el código de tiempo lo dice siempre una sola, y sin callarse entre una y otra", async () => {
    for (const how of ["go", "join", "blend"] as const) {
      beforeAnother();
      lit = true;
      saveMix(band, { ...setClickApart(savedMix(band), true), master: 0 });
      const [first, second] = [act("una", [INTRO], how), act("otra", [VERSE])];
      await playing({ ...first, hour: 1 }, { ...second, hour: 2 });
      const una = table("una");
      const { end } = una;
      // Con otra app adelante: la pantalla se entera tarde, y las luces no pueden esperarla.
      await pass(end + BAR + 3 - now, undefined, HIDDEN);
      expect(program.at).toBe(1);
      const [one, other] = [una, table("otra")].map(({ heard }) =>
        heard.filter(({ band }) => band > 0.2).map(({ at }) => at),
      ) as [number[], number[]];
      // Un bloque puede tener el final de una y el principio de la otra.
      expect(Math.max(...one), how).toBeLessThan((other[0] as number) + 0.004);
      // La que entra espera a que empiece un cuadro entero.
      const pause = how === "go" ? 1.2 : 0.05;
      expect((other[0] as number) - Math.max(...one), how).toBeLessThan(pause);
      expect(other[0], how).toBeLessThan(end + pause);
      whole();
    }
  });

  it("si se arrepienten de pasar, lo sigue diciendo la que suena", async () => {
    lit = true;
    saveMix(band, { ...setClickApart(savedMix(band), true), master: 0 });
    const first = act("una", [INTRO, VERSE], "blend");
    await playing({ ...first, hour: 1 }, { ...act("otra", [VERSE]), hour: 2 });
    program.passNow();
    program.cancel();
    await pass(4);
    expect(program.at).toBe(0);
    const late = now - 1;
    expect(table("una").loudest("band", late)).toBeCloseTo(0.3, 2);
    expect(table("otra").loudest("band")).toBe(0);
  });

  it("«Espera»: queda lista, y no suena nada hasta que la tocan", async () => {
    await playing(act("una", [FINAL]), act("otra", [VERSE]));
    const { end } = table("una");
    await turned();
    expect(now).toBeGreaterThan(end + 1);
    expect(program.at).toBe(1);
    expect(here().view()).toMatchObject({ mode: "waiting", section: 0 });
    await pass(8);
    expect(table("otra").loudest("click")).toBe(0);
    expect(table("otra").loudest("band")).toBe(0);
    here().start();
    await pass(BAR + 1);
    expect(here().view().mode).toBe("playing");
    whole();
  });

  it("con otra app adelante, que deja mirar una vez por segundo, cae igual de justo", async () => {
    await playing(act("una", [INTRO], "join"), act("otra", [VERSE]));
    const { end } = table("una");
    await pass(end + 3 - now, undefined, HIDDEN);
    expect(program.at).toBe(1);
    expect(Math.abs(table("otra").entrance - end)).toBeLessThan(EXACT);
    steady();
    whole();
  });

  it("de 44.100 a 48.000, cada una por su salida, el oído no nota la diferencia", async () => {
    await playing(act("una", [INTRO], "join"), between("click", 48_000));
    const { end } = table("una");
    await turned();
    await pass(4);
    expect(Math.abs(table("momento").entrance - end)).toBeLessThan(0.004);
    steady();
    expect([...outputs.keys()]).toEqual([44_100, 48_000]);
  });

  it("a un pad o a un click se entra con el compás: no hay banda que esperar", async () => {
    for (const how of ["go", "join", "blend"] as const) {
      beforeAnother();
      await playing(act("una", [FINAL], how), between("both"));
      const { end } = table("una");
      await turned();
      await pass(4);
      expect(Math.abs(table("momento").entrance - end)).toBeLessThan(EXACT);
      steady();
      expect(pad.note).toBe(2);
    }
  });

  it("«Fundido» hacia un pad: la banda se va de a poco debajo", async () => {
    await playing(act("una", [INTRO], "blend"), between("pad"));
    const una = table("una");
    const { end } = una;
    await turned();
    expect(Math.abs(now - (end - 4))).toBeLessThan(0.05);
    await pass(5);
    expect(pad.note).toBe(2);
    expect(una.loudest("band", end - 3.9, end - 3)).toBeGreaterThan(0.02);
    expect(una.loudest("band", end + 0.02)).toBe(0);
    expect(here().view().mode).toBe("playing");
  });

  it("la última no pasa a ninguna, y lo que no está en el equipo se saltea", async () => {
    await playing(act("una", [FINAL], "go"), null, act("otra", [FINAL], "go"), null);
    expect(program.next).toBe(2);
    await turned();
    expect(program.at).toBe(2);
    expect(program.previous).toBe(0);
    expect(program.next).toBeNull();
    const { turns } = program;
    await pass(20);
    expect(program.turns).toBe(turns);
    expect(here().view().mode).toBe("waiting");
  });

  it("la misma dos veces seguidas: termina, y vuelve a contar", async () => {
    const [first, second] = [act("una", [FINAL], "go"), act("una", [FINAL], "wait")];
    second.song = first.song;
    await playing(first, second);
    expect(open()).toEqual(["una"]);
    await turned();
    expect(program.at).toBe(1);
    await pass(0.5);
    expect(here().view().mode).toBe("countIn");
    await pass(BAR);
    expect(here().view().mode).toBe("playing");
    expect(open()).toEqual(["una"]);
  });
});

describe("lo que se toca mientras tanto", () => {
  it("«Terminar» no arranca la que sigue, aunque estuviera enganchada", async () => {
    await playing(act("una", [INTRO, VERSE], "go"), act("otra", [VERSE]));
    here().finish();
    await turned();
    expect(program.at).toBe(1);
    await pass(5);
    expect(here().view().mode).toBe("waiting");
    expect(table("otra").loudest("click")).toBe(0);
  });

  it("con una pausa no se pasa a ninguna", async () => {
    await playing(act("una", [FINAL], "go"), act("otra", [VERSE]));
    // Cuando ya estaba pedido.
    await pass(table("una").end - 2 - now);
    here().pause();
    await pass(8);
    expect(program.at).toBe(0);
    expect(here().view().mode).toBe("paused");
    expect(table("otra").loudest("click")).toBe(0);
    here().resume();
    await turned();
    await pass(BAR + 1);
    expect(here().view().mode).toBe("playing");
  });

  it("repetir la última cuando la otra ya estaba por arrancar la deja para después", async () => {
    await playing(act("una", [INTRO], "join"), act("otra", [VERSE]));
    const { end } = table("una");
    await pass(end - 1 - now);
    here().again();
    await pass(2);
    expect(program.at).toBe(0);
    expect(here().view()).toMatchObject({ mode: "playing", bar: 0 });
    expect(table("otra").loudest("band")).toBe(0);
    await turned();
    await pass(0.5);
    // La vuelta entera después.
    expect(Math.abs(table("otra").entrance - (end + 4 * BAR))).toBeLessThan(EXACT);
    steady();
    whole();
  });

  it("si la otra ya empezó a sonar, un toque que llega tarde no la frena", async () => {
    await playing(act("una", [INTRO], "join"), act("otra", [VERSE]));
    const { end } = table("una");
    // El parlante va un poco atrás: la pantalla todavía muestra la primera.
    for (const output of outputs.values()) Object.assign(output, { baseLatency: 0.2 });
    await pass(end + 0.1 - now);
    expect(program.at).toBe(0);
    program.link(false);
    await pass(0.3);
    expect(program.at).toBe(1);
    expect(here().view().mode).toBe("playing");
    steady();
  });

  it("se engancha y se desengancha mientras suena", async () => {
    await playing(act("una", [INTRO]), act("otra", [VERSE]));
    expect(program.pass).toBe("wait");
    program.link(true);
    expect(program.pass).toBe("go");
    await pass(table("una").end - 2 - now);
    program.link(false);
    await turned();
    await pass(5);
    expect(here().view().mode).toBe("waiting");
    expect(table("otra").loudest("click")).toBe(0);
  });

  it("al enganchar vale lo que diga la lista", async () => {
    await playing(act("una", [INTRO], "join"), act("otra", [VERSE]));
    program.link(false);
    expect(program.pass).toBe("wait");
    program.link(true);
    expect(program.pass).toBe("join");
  });

  it("el pedal, en la última parte, engancha la que sigue y no la suelta con otro toque", async () => {
    await playing(act("una", [INTRO]), act("otra", [VERSE]));
    here().advance();
    expect(program.pass).toBe("go");
    await pass(1);
    here().advance();
    expect(program.pass).toBe("go");
    expect(program.at).toBe(0);
    await turned();
    await pass(BAR + 1);
    expect(here().view().mode).toBe("playing");
  });

  it("una llamada justo en el cambio frena todo: al volver, nada suena solo", async () => {
    await playing(act("una", [INTRO], "go"), act("otra", [VERSE]));
    await pass(table("una").end - 1 - now);
    const [speaker] = outputs.values();
    Object.assign(speaker as Output, { state: "suspended" });
    // El reloj de audio también se queda quieto.
    const { advance } = Output.prototype;
    Object.assign(speaker as Output, { advance() {} });
    await pass(1.2);
    expect(here().view().asleep).toBe(true);
    Object.assign(speaker as Output, { state: "running", advance });
    await pass(8);
    expect(program.at).toBe(0);
    expect(here().view().mode).toBe("paused");
    expect(table("otra").loudest("click")).toBe(0);
  });

  it("si frenan la que recién entró, lo que quedaba de la anterior también se calla", async () => {
    await playing(act("una", [INTRO], "join"), act("otra", [VERSE]));
    await turned();
    await pass(0.2);
    expect(table("una").loudest("band", now - 0.1)).toBeGreaterThan(0.01);
    here().pause();
    await pass(0.5);
    expect(table("una").loudest("band", now - 0.2)).toBe(0);
    expect(table("otra").loudest("band", now - 0.2)).toBe(0);
  });

  it("probar un orden cerca del final no arranca la que sigue", async () => {
    await ready(act("una", [INTRO], "go"), act("otra", [VERSE]));
    here().listen((songAt(0).sections[0]?.end as number) - 2 * 44_100);
    await pass(8);
    expect(program.at).toBe(0);
    expect(here().view().mode).toBe("waiting");
    expect(table("otra").loudest("click")).toBe(0);
  });

  it("el click que se mueve sonando también cambia en la que ya está lista", async () => {
    await playing(act("una", [INTRO], "go"), act("otra", [VERSE]));
    const quiet = change(savedMix(songAt(0)), "click", { muted: true });
    here().setMix(quiet);
    saveMix(songAt(0), quiet);
    program.refresh();
    await turned();
    await pass(BAR + 1);
    expect(table("otra").loudest("click")).toBe(0);
    expect(table("otra").loudest("band")).toBeGreaterThan(0.05);
  });
});

describe("pasar ya", () => {
  it("de la banda: desde el próximo compás se va apagando, y la otra cuenta", async () => {
    await playing(act("una", [INTRO, VERSE]), act("otra", [CHORUS]));
    const una = table("una");
    const bar = una.when(songAt(0).sections[0]?.start as number) + BAR;
    program.passNow();
    expect(program.hurrying).toBe(true);
    await turned();
    expect(Math.abs(now - bar)).toBeLessThan(0.05);
    expect(program.hurrying).toBe(false);
    await pass(BAR + 1);
    expect(table("otra").entrance).toBeCloseTo(bar + BAR, 3);
    steady();
    expect(una.loudest("band", bar + BAR + 0.02)).toBe(0);
    whole();
  });

  it("de un click sin canción: se corta justo cuando empieza la cuenta", async () => {
    await playing(between("click"), act("otra", [VERSE]));
    await pass(6);
    const start = table("momento").entrance;
    program.passNow();
    await turned();
    await pass(BAR + 1);
    steady();
    // Cae en un compás de los que venía marcando.
    const bars = (table("otra").entrance - start) / BAR;
    expect(Math.abs(bars - Math.round(bars))).toBeLessThan(0.001);
  });

  it("de un pad: cuenta enseguida, y el pad la acompaña hasta que entra la banda", async () => {
    await playing(between("pad"), act("otra", [VERSE]));
    expect(pad.note).toBe(2);
    const asked = now;
    program.passNow();
    await turned();
    expect(now - asked).toBeLessThan(0.4);
    expect(here().view().mode).toBe("countIn");
    expect(pad.stop).toHaveBeenLastCalledWith(3, expect.closeTo(BAR, 0));
    await pass(BAR + 1);
    expect(here().view().mode).toBe("playing");
  });

  it("durante la cuenta: deja esa y cuenta la otra", async () => {
    await ready(act("una", [INTRO]), act("otra", [VERSE]));
    here().start();
    await pass(1);
    program.passNow();
    await turned(1);
    await pass(BAR + 1);
    expect(here().view().mode).toBe("playing");
    expect(table("una").loudest("band")).toBe(0);
    // Desde la primera que se oye de la otra, el pulso es uno solo.
    steady(table("otra").ticks[0]);
  });

  it("de un momento a otro, que tampoco terminan solos", async () => {
    await playing(between("pad"), between("click"), act("otra", [VERSE]));
    program.passNow();
    await turned();
    expect(program.at).toBe(1);
    await pass(5);
    expect(here().view().mode).toBe("playing");
    expect(pad.note).toBeNull();
    program.passNow();
    await turned();
    await pass(BAR + 1);
    expect(program.at).toBe(2);
    steady();
  });

  it("la misma otra vez: frena y cuenta de nuevo", async () => {
    const [first, second] = [act("una", [INTRO, VERSE]), act("una", [INTRO, VERSE])];
    second.song = first.song;
    await playing(first, second);
    program.passNow();
    await turned();
    await pass(0.5);
    expect(here().view().mode).toBe("countIn");
    await pass(BAR);
    expect(here().view()).toMatchObject({ mode: "playing", section: 0 });
  });

  it("si la otra no terminó de abrirse, queda pedido y pasa cuando puede", async () => {
    let done = () => {};
    slow.otra = new Promise<void>((resolve) => {
      done = resolve;
    });
    await playing(act("una", [INTRO, VERSE]), act("otra", [CHORUS]));
    program.passNow();
    await pass(3);
    expect(program.at).toBe(0);
    expect(program.hurrying).toBe(true);
    done();
    await turned(4);
    await pass(BAR + 1);
    expect(here().view().mode).toBe("playing");
    steady();
  });

  it("si mientras tanto eligen otra parte, ya no se pasa", async () => {
    slow.otra = new Promise(() => {});
    await playing(act("una", [INTRO, VERSE]), act("otra", [CHORUS]));
    program.passNow();
    await pass(1);
    here().goTo(1);
    expect(program.hurrying).toBe(false);
  });

  it("mientras no arrancó la otra se puede cancelar, y la que suena sigue como si nada", async () => {
    await playing(act("una", [INTRO, VERSE]), act("otra", [CHORUS]));
    const una = table("una");
    program.passNow();
    await pass(0.3);
    program.cancel();
    expect(program.hurrying).toBe(false);
    await pass(3 * BAR);
    expect(program.at).toBe(0);
    expect(here().view()).toMatchObject({ mode: "playing", section: 0 });
    expect(una.loudest("band", now - BAR)).toBeGreaterThan(0.05);
    expect(table("otra").loudest("click")).toBe(0);
    steady();
    whole();
  });

  it("cancelar cuando la otra ya está contando no corta nada", async () => {
    await playing(act("una", [INTRO, VERSE]), act("otra", [CHORUS]));
    program.passNow();
    await turned();
    program.cancel();
    await pass(BAR + 1);
    expect(program.at).toBe(1);
    expect(here().view().mode).toBe("playing");
    steady();
  });

  it("tocar dos veces es lo mismo que una", async () => {
    await playing(act("una", [INTRO, VERSE]), act("otra", [CHORUS]), act("tercera", [FINAL]));
    program.passNow();
    program.passNow();
    await pass(0.3);
    program.passNow();
    await turned();
    expect(program.at).toBe(1);
    await pass(6);
    expect(program.at).toBe(1);
  });

  it("el botón grande, en una última parte sin final, pasa ya", async () => {
    await playing(act("una", ["click"]), act("otra", [VERSE]));
    here().advance();
    expect(program.hurrying).toBe(true);
    await turned();
    expect(program.at).toBe(1);
  });
});

describe("elegir otra", () => {
  it("con todo parado se pasa a ella; sonando, queda como la que sigue", async () => {
    await ready(act("una", [INTRO], "go"), act("otra", [VERSE]), act("tercera", [FINAL]));
    expect(open()).toEqual(["una", "otra"]);
    program.pick(2);
    await settle();
    await pass(0.3);
    expect(program.at).toBe(2);
    expect(program.next).toBeNull();
    expect(open()).toEqual(["tercera"]);
    program.pick(0);
    await settle();
    await pass(0.3);
    here().start();
    await pass(BAR + 1);
    program.pick(2);
    expect(program.at).toBe(0);
    expect(program.next).toBe(2);
    await pass(0.3);
    expect(open()).toEqual(["una", "tercera"]);
    await turned();
    expect(program.at).toBe(2);
    // Elegida a mano fue por esa vez.
    expect(program.next).toBeNull();
  });

  it("con el teclado: parado va a esa, y sonando pasa ya", async () => {
    await ready(act("una", [INTRO, VERSE]), act("otra", [VERSE]), act("tercera", [CHORUS]));
    expect([program.running, program.sounding]).toEqual([true, false]);
    program.goTo(1);
    await settle();
    await pass(0.3);
    expect(program.at).toBe(1);
    here().start();
    await pass(BAR + 1);
    expect(program.sounding).toBe(true);
    program.goTo(2);
    expect(program.hurrying).toBe(true);
    await turned();
    await pass(BAR + 1);
    expect(program.at).toBe(2);
    expect(here().view().mode).toBe("playing");
    steady(table("tercera").ticks[0]);
    // Ir a la que ya suena no la hace empezar de nuevo.
    const { turns } = program;
    program.goTo(2);
    await pass(1);
    expect([program.turns, program.hurrying]).toEqual([turns, false]);
  });

  it("se puede volver a una de antes", async () => {
    await ready(act("una", [FINAL]), act("otra", [VERSE]));
    program.pick(1);
    await settle();
    await pass(0.3);
    expect(program.previous).toBe(0);
    program.pick(0);
    await settle();
    await pass(0.3);
    expect(program.at).toBe(0);
    here().start();
    await pass(BAR + 1);
    expect(here().view().mode).toBe("playing");
    expect(open()).toEqual(["una", "otra"]);
  });

  it("elegir la que ya estaba no cambia nada, y la que no está tampoco", async () => {
    await ready(act("una", [INTRO]), null);
    const { turns } = program;
    program.pick(0);
    program.pick(1);
    program.pick(7);
    expect(program.turns).toBe(turns);
  });

  it("si la lista cambia, la que estaba lista y ya no va se suelta", async () => {
    const [una, otra, tercera] = [
      act("una", [INTRO]),
      act("otra", [VERSE]),
      act("tercera", [FINAL]),
    ];
    await ready(una, otra);
    list = [una, tercera];
    program.setList(list);
    await settle();
    await pass(0.3);
    expect(open()).toEqual(["una", "tercera"]);
  });

  /** Lo que hace la pantalla cuando agregan una canción mientras tocan. */
  const add = (extra: Act) => {
    program.settle();
    const place = program.at + 1;
    list = list.toSpliced(place, 0, extra);
    program.setList(list);
    program.pick(place);
  };

  it("una que piden en el momento es la que sigue, y la que suena ni se entera", async () => {
    await playing(act("una", [INTRO], "go"), act("otra", [VERSE]));
    const start = table("una").end;
    await pass(start - now - BAR);
    add(act("pedida", [CHORUS]));
    expect(program.next).toBe(1);
    await turned();
    // La que estaba lista se soltó, y la pedida entró a tiempo: contando apenas terminó la otra.
    expect(open()).toEqual(["una", "pedida"]);
    await pass(2 * BAR);
    expect(here().view().mode).toBe("playing");
    steady(start - 2 * BAR);
    // Y después viene la que estaba.
    expect(program.next).toBe(2);
    await pass(1);
    expect(open()).toContain("otra");
    whole();
  });

  it("si es de otra frecuencia, su salida se abre en el mismo toque", async () => {
    await playing(act("una", [VERSE]), act("otra", [CHORUS]));
    expect([...outputs.keys()]).toEqual([44_100]);
    program.setList([list[0] as Act, between("pad", 48_000), list[1] as Act]);
    expect([...outputs.keys()]).toEqual([44_100, 48_000]);
  });

  it("si la otra ya estaba empezando, la que piden va después de esa", async () => {
    await playing(act("una", [INTRO], "join"), act("otra", [VERSE]), act("tercera", [FINAL]));
    // El oído todavía está en la primera, pero la segunda ya salió.
    await pass(40, () => table("otra")?.rig.engineStatus().phase === "playing");
    add(act("pedida", [CHORUS]));
    expect(program.at).toBe(1);
    expect(program.next).toBe(2);
    // Recién se abre cuando se deja de oír la primera.
    await pass(8, () => open().includes("pedida"));
    expect(here().view().mode).toBe("playing");
    expect(open()).toEqual(["otra", "pedida"]);
    whole();
  });

  it("con todo parado se pasa a la que piden", async () => {
    await ready(act("una", [INTRO]), act("otra", [VERSE]));
    add(act("pedida", [CHORUS]));
    await settle();
    await pass(0.3);
    expect(program.at).toBe(1);
    expect(open()).toEqual(["pedida", "otra"]);
  });
});

describe("cuando no queda otra", () => {
  it("se sabe que se tocó todo recién cuando termina la última", async () => {
    await playing(act("una", [INTRO], "go"), act("otra", [FINAL]));
    await turned();
    expect(program.done).toBe(false);
    await pass(40, () => program.done);
    expect(program.done).toBe(true);
    // La piden otra vez: todavía no terminaron.
    here().start();
    await pass(1);
    expect(program.done).toBe(false);
    here().stopNow();
    await pass(1);
    expect(program.done).toBe(false);
  });
});

describe("lo que está abierto", () => {
  it("nunca hay más de dos canciones, y la que pasó se suelta cuando no se oye más", async () => {
    const acts = ["a", "b", "c", "d"].map((id) => act(id, [FINAL], "join"));
    await playing(...acts);
    let most = 0;
    const watch = () => {
      most = Math.max(most, open().length);
      return program.at === 3;
    };
    await pass(60, watch);
    expect(program.at).toBe(3);
    expect(most).toBe(2);
    await pass(4);
    expect(open()).toEqual(["d"]);
    whole();
  });

  it("al salir se suelta todo", async () => {
    await playing(act("una", [INTRO]), act("otra", [VERSE]));
    program.close();
    expect(open()).toEqual([]);
  });

  it("otra versión de la que está en escena se abre de nuevo, y la que sigue ni se entera", async () => {
    await ready(act("una", [INTRO]), act("otra", [VERSE]));
    const next = table("otra");
    const other = act("una", [FINAL]);
    program.perform(other.song, other.load, () => ({
      mix: savedMix(other.song),
      ...{ click: PLAIN, padPlan: NO_PAD },
    }));
    await settle();
    await pass(0.3);
    expect(program.opened(other.song)?.stage?.song).toBe(other.song);
    expect(next.open).toBe(true);
    expect(open()).toEqual(["otra", "una"]);
  });
});

describe("cuando la que sigue falla", () => {
  it("se avisa, la que suena sigue, y cuando le toca se prueba otra vez", async () => {
    broken.add("otra");
    await playing(act("una", [FINAL], "go"), act("otra", [VERSE]));
    expect(program.trouble).not.toBeNull();
    program.passNow();
    await pass(0.1);
    expect(program.hurrying).toBe(false);
    expect(here().view().mode).toBe("playing");
    broken.clear();
    await turned();
    expect(program.at).toBe(1);
    expect(program.trouble).toBeNull();
    await settle();
    await pass(BAR + 1);
    // Venía enganchada: arranca apenas puede.
    expect(here().view().mode).toBe("playing");
  });

  it("si sigue sin andar, queda dicho en su pantalla, con el pad que ya sonaba", async () => {
    broken.add("otra");
    savePadPlan({ id: "una" }, { along: false, after: true });
    await playing(act("una", [FINAL], "go"), act("otra", [VERSE]));
    await turned();
    await settle();
    expect(pad.note).toBe(2);
    expect(program.opened(songAt(1))?.problem).not.toBeNull();
    broken.clear();
    program.open();
    expect(pad.follow).toHaveBeenCalled();
    await settle();
    expect(program.opened(songAt(1))?.stage).not.toBeNull();
  });

  it("si tarda más de la cuenta en abrirse, ya no arranca sola", async () => {
    let done = () => {};
    slow.otra = new Promise<void>((resolve) => {
      done = resolve;
    });
    await playing(act("una", [FINAL], "go"), act("otra", [VERSE]));
    await turned();
    await pass(7);
    done();
    await settle();
    await pass(3);
    expect(here().view().mode).toBe("waiting");
    expect(table("otra").loudest("click")).toBe(0);
  });
});
