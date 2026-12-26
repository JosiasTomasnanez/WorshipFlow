/** Un equipo que dirige y otros que lo siguen, con un wifi que demora y cada uno con su reloj. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Status } from "../audio/protocol";
import type { Lineup, Row } from "../live/lineup";
import { look, QUIET, type Source, STILL } from "../live/look";
import { type Channel, change, freshMix, type Mix } from "../live/mix";
import type { Opened } from "../live/opened";
import { demoSong, type Song } from "../song/demo";
import type { Pass } from "../song/setlist";
import { Follower, type Me, type Socket } from "./follower";
import { Host, type Scene } from "./host";
import { REPLACED, WRONG_CODE } from "./wire";

const first = demoSong("short");
const second: Song = { ...demoSong("short"), id: "otra", title: "Otra" };
const third: Song = { ...demoSong("short"), id: "tercera", title: "Tercera" };
const RATE = first.timeline.sampleRate / 1000;

/** El reloj del que dirige marca otra cosa que el de los demás. */
const APART = 123_456;
const there = () => performance.now() + APART;

/** Lo que tarda cada mensaje. */
let delay: number;
let host: Host;
/** Lo que tiene enchufado cada uno, por su número. */
let sockets: Map<number, Wire>;
let count: number;
/** Los mensajes de verdad, sin contar los de la hora. */
let sent: { to: number; type: string }[];

/** Una conexión, del lado del que mira. Del otro está el servidor de la app. */
class Wire implements Socket {
  readyState: Socket["readyState"] = 0;
  onopen: Socket["onopen"] = null;
  onmessage: Socket["onmessage"] = null;
  onclose: Socket["onclose"] = null;
  /** Se perdió la señal: nada llega, y nadie se entera. */
  dead = false;
  readonly id = ++count;

  constructor(right = true) {
    sockets.set(this.id, this);
    setTimeout(() => {
      this.readyState = 1;
      this.onopen?.call(this as never, {} as Event);
      if (!right) this.cut(WRONG_CODE);
    }, delay * 2);
  }

  send(data: string) {
    if (this.readyState !== 1) throw new Error("todavía no estaba conectado");
    this.travel(() => {
      if (!data.startsWith("t ")) return host.said(this.id, data);
      const answer = `${data} ${there()}`;
      this.travel(() => this.hear(answer));
    });
  }

  close() {
    if (this.readyState === 3) return;
    this.readyState = 3;
    this.travel(() => host.left(this.id));
  }

  travel(arrive: () => void) {
    if (!this.dead) setTimeout(() => !this.dead && arrive(), delay);
  }

  hear(data: string) {
    this.onmessage?.call(this as never, { data } as MessageEvent);
  }

  /** Lo corta el otro lado. */
  cut(code: number) {
    this.readyState = 3;
    this.dead = true;
    this.onclose?.call(this as never, { code } as CloseEvent);
    host.left(this.id);
  }
}

/** La música del que dirige, sin motor: suena desde que se le dice. */
class Deck {
  status: Status = STILL;
  since = 0;
  shown: Source | null = null;
  readonly taps: unknown[][] = [];
  readonly song: Song;

  constructor(song: Song) {
    this.song = song;
    const note =
      (name: string) =>
      (...extra: unknown[]) =>
        this.taps.push([name, ...extra]);
    for (const name of ["goTo", "step", "toggleRepeat", "advance", "pause", "start"]) {
      Object.assign(this, { [name]: note(name) });
    }
  }

  level({ id }: Pick<Channel, "id">, side: number) {
    return id === "drums" ? 0.5 + side / 4 : 0;
  }
  outputLevel(side: number) {
    return side / 2;
  }

  play(position: number) {
    this.since = performance.now() - position / RATE;
    this.status = { ...STILL, phase: "playing" };
  }

  view() {
    const time = performance.now() / 1000;
    const still = this.status.phase === "stopped";
    const position = still ? 0 : (performance.now() - this.since) * RATE;
    const status = { ...this.status, position, time };
    this.shown = { status, heard: position, intent: QUIET, still, time };
    return look(this.song, status, position, QUIET);
  }
}

const program = {
  at: 0,
  next: null as number | null,
  previous: null as number | null,
  pass: "wait" as Pass,
  hurrying: false,
  trouble: null,
  running: false,
  sounding: false,
  decks: new Map<Song, Deck>(),
  opened: (song: Song) => ({ stage: program.decks.get(song) ?? null }) as unknown as Opened,
  pick: vi.fn(),
  goTo: vi.fn(),
  passNow: vi.fn(),
  cancel: vi.fn(),
  link: vi.fn(),
};
const scene = (song: Song, more: Partial<Scene> = {}): Scene => ({ song, program, ...more });
const row = (id: string, song: Song | null): Row => ({
  ...{ id, title: song?.title ?? "No está", note: "", pass: "wait", song },
});
const lineup: Lineup = {
  ...{ id: "domingo", title: "Domingo", detail: "" },
  rows: [row("a", first), row("b", second), row("c", null), row("d", third)],
};

const join = (me: Partial<Me> = {}, right = true) =>
  new Follower({ token: "t1", name: "Ana", device: "Celu", ...me }, () => new Wire(right));

/** Lo que dibuja el que dirige, mientras pasa el tiempo. */
let drawing: ReturnType<typeof setInterval>;
const wait = (time: number) => vi.advanceTimersByTime(time);
const deckOf = (song: Song) => program.decks.get(song) as Deck;

beforeEach(() => {
  vi.useFakeTimers();
  delay = 8;
  count = 0;
  sent = [];
  sockets = new Map();
  const kept = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => kept.get(key) ?? null,
    setItem: (key: string, value: string) => kept.set(key, value),
  });
  program.decks = new Map();
  Object.assign(program, { at: 0, next: null, previous: null, running: false, sounding: false });
  vi.clearAllMocks();
  const line = {
    send(to: number, message: string) {
      sent.push({ to, type: JSON.parse(message).type });
      const socket = sockets.get(to);
      socket?.travel(() => socket.hear(message));
    },
    drop: (who: number) => sockets.get(who)?.cut(REPLACED),
  };
  host = new Host(line, there);
  drawing = setInterval(() => host.tick(), 16);
});
afterEach(() => {
  clearInterval(drawing);
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("mirar", () => {
  it("al entrar se ve lo que hay en escena, por donde va", () => {
    program.decks.set(first, new Deck(first));
    deckOf(first).play(RATE * 9000);
    host.show(scene(first));
    wait(3000);
    const one = join();
    expect(one.link).toBe("joining");
    wait(200);
    expect(one.link).toBe("in");
    expect(one.song).toMatchObject({ title: first.title, stems: [] });
    const { section, bar, mode } = deckOf(first).view();
    expect(one.view()).toMatchObject({ section, bar, mode: "playing" });
    expect(mode).toBe("playing");
    // Los relojes no marcan lo mismo, y los mensajes tardan. Lo que se ve, coincide.
    const real = deckOf(first).shown?.heard as number;
    expect(Math.abs(one.position() - real) / RATE).toBeLessThan(2);
    one.close();
  });

  it("si no hay ninguna canción abierta, lo dice; y cuando la abren, aparece", () => {
    const one = join();
    wait(200);
    expect([one.link, one.song]).toEqual(["in", null]);
    host.show(scene(first, { order: "Corta" }));
    wait(50);
    expect(one.song?.title).toBe(first.title);
    expect(one.turn).toMatchObject({ ready: false, order: "Corta" });
    expect(one.view().mode).toBe("waiting");
    host.show(null);
    wait(50);
    expect(one.song).toBeNull();
    one.close();
  });

  it("la canción que sigue llega antes: al pasar a ella ya está", () => {
    host.show(scene(first, { lineup }));
    program.next = 1;
    const one = join();
    wait(300);
    const songs = () => sent.filter(({ type }) => type === "song").length;
    expect(songs()).toBe(2);
    expect(one.lineup?.rows.map(({ title }) => title)).toEqual([
      ...[first.title, "Otra", "No está", "Tercera"],
    ]);
    Object.assign(program, { at: 1, next: 3 });
    host.show(scene(second, { lineup }));
    wait(delay + 1);
    expect(one.song?.title).toBe("Otra");
    expect(one.turn).toMatchObject({ at: 1, next: 3 });
    expect(songs()).toBe(3);
    one.close();
  });

  it("casi no hace falta mandar nada mientras suena", () => {
    program.decks.set(first, new Deck(first));
    deckOf(first).play(0);
    host.show(scene(first));
    const one = join();
    wait(1000);
    sent = [];
    wait(10_000);
    expect(sent.length).toBeLessThan(10);
    expect(one.view().bar + one.view().section).toBeGreaterThan(0);
    one.close();
  });

  it("sin nadie mirando no se manda nada, y quien entra después recibe lo de ese momento", () => {
    host.show(scene(first));
    const one = join();
    wait(200);
    one.close();
    wait(200);
    expect(host.guests).toEqual([]);
    sent = [];
    host.show(scene(second));
    wait(1000);
    expect(sent).toEqual([]);
    const other = join({ token: "t2" });
    wait(200);
    expect(other.song?.title).toBe("Otra");
    expect(sent.filter(({ type }) => type === "song")).toHaveLength(1);
    other.close();
  });

  it("si el código no es, no insiste", () => {
    const one = join({}, false);
    wait(20_000);
    expect(one.link).toBe("refused");
    expect(count).toBe(1);
    one.close();
  });
});

describe("si se corta", () => {
  it("la pantalla sigue sola, avisa, y vuelve a engancharse", () => {
    program.decks.set(first, new Deck(first));
    deckOf(first).play(0);
    host.show(scene(first));
    const one = join();
    wait(2000);
    (sockets.get(1) as Wire).dead = true;
    const links = [one.link];
    for (let time = 0; time < 12_000; time += 100) {
      wait(100);
      if (one.link !== links.at(-1)) links.push(one.link);
      // En todo ese rato se ve lo mismo que en el otro equipo.
      const { section, bar } = deckOf(first).view();
      expect(one.view()).toMatchObject({ section, bar });
    }
    expect(links).toEqual(["in", "lost", "in"]);
    // La conexión de antes no queda como si fuera otra persona.
    expect(host.guests.map(({ id }) => id)).toEqual([2]);
    one.close();
  });

  it("al desbloquear el celu no espera: prueba enseguida", () => {
    const one = join();
    wait(1000);
    one.hurry();
    expect(count).toBe(1);
    (sockets.get(1) as Wire).dead = true;
    wait(4500);
    one.hurry();
    expect(count).toBe(2);
    one.close();
  });

  it("abierta dos veces en el mismo equipo, sigue solo la última", () => {
    const one = join();
    wait(200);
    const two = join();
    wait(200);
    expect([one.link, two.link]).toEqual(["moved", "in"]);
    one.hurry();
    wait(20_000);
    expect([one.link, two.link]).toEqual(["moved", "in"]);
    expect(host.guests.map(({ id }) => id)).toEqual([2]);
    expect(count).toBe(2);
    one.close();
    two.close();
  });

  it("mientras el otro equipo no contesta, sigue probando", () => {
    delay = 60_000;
    const one = join();
    wait(30_000);
    expect(count).toBeGreaterThan(2);
    expect(one.link).toBe("joining");
    one.close();
  });
});

describe("manejar desde otro equipo", () => {
  const ready = () => {
    program.decks.set(first, new Deck(first));
    deckOf(first).play(0);
    host.show(scene(first, { lineup }));
    program.next = 1;
    const one = join();
    wait(300);
    return one;
  };

  it("solo con permiso, y el permiso queda para la próxima", () => {
    const one = ready();
    one.hands.pause();
    wait(50);
    expect(deckOf(first).taps).toEqual([]);

    one.wish(true);
    wait(50);
    expect(host.guests).toMatchObject([{ name: "Ana", wishes: true, may: false }]);
    expect(one.you).toEqual({ may: false, wishes: true });
    host.allow("t1", true);
    wait(50);
    expect(one.you).toEqual({ may: true, wishes: false });
    one.hands.pause();
    one.hands.goTo(2);
    wait(50);
    expect(deckOf(first).taps).toEqual([["pause"], ["goTo", 2]]);
    one.close();
    wait(50);

    const again = join();
    wait(200);
    expect(again.you.may).toBe(true);
    host.allow("t1", false);
    wait(50);
    again.hands.pause();
    wait(50);
    expect(deckOf(first).taps).toHaveLength(2);
    again.close();
  });

  it("cambiarse el nombre no borra lo que pidió", () => {
    const one = ready();
    one.wish(true);
    one.rename("Ana (voz)");
    wait(50);
    expect(host.guests).toMatchObject([{ name: "Ana (voz)", wishes: true }]);
    expect(one.you).toEqual({ may: false, wishes: true });
    one.close();
  });

  it("un toque que tardó demasiado en llegar no hace nada", () => {
    const one = ready();
    host.allow("t1", true);
    wait(50);
    delay = 900;
    one.hands.pause();
    wait(2000);
    expect(deckOf(first).taps).toEqual([]);
    one.close();
  });

  it("si mientras viajaba cambió lo que hacía el botón, tampoco", () => {
    const one = ready();
    host.allow("t1", true);
    wait(50);
    one.hands.toggleRepeat();
    // Justo antes de que llegue, la pusieron a repetir en el otro equipo.
    deckOf(first).status = { ...deckOf(first).status, looping: 0 };
    wait(50);
    expect(deckOf(first).taps).toEqual([]);
    one.hands.toggleRepeat();
    wait(50);
    expect(deckOf(first).taps).toEqual([["toggleRepeat"]]);
    one.close();
  });

  it("el repertorio también: cada canción por su nombre, aunque la lista haya cambiado", () => {
    const one = ready();
    host.allow("t1", true);
    wait(50);
    one.list.pick(3);
    one.list.goTo(1);
    one.list.passNow();
    one.list.link(true);
    const moved = { ...lineup, rows: [row("nueva", third), ...lineup.rows] };
    program.next = 2;
    host.show(scene(first, { lineup: moved }));
    wait(50);
    expect(program.pick).toHaveBeenCalledWith(4);
    expect(program.goTo).toHaveBeenCalledWith(2);
    expect(program.passNow).toHaveBeenCalledTimes(1);
    expect(program.link).toHaveBeenCalledWith(true);
    one.close();
  });

  it("si ya se pasó a otra canción, era para la de antes", () => {
    const one = ready();
    host.allow("t1", true);
    program.decks.set(second, new Deck(second));
    wait(50);
    one.hands.pause();
    one.list.passNow();
    program.at = 1;
    host.show(scene(second, { lineup }));
    wait(50);
    expect(deckOf(second).taps).toEqual([]);
    expect(program.passNow).not.toHaveBeenCalled();
    one.close();
  });

  it("lo que no se entiende no rompe nada", () => {
    const one = ready();
    host.allow("t1", true);
    wait(50);
    const at = there();
    const saw = {};
    for (const odd of [
      ...["", "{", "null", "[]", "7", '{"type":"hello"}', '{"type":"tap"}'],
      JSON.stringify({ type: "tap", at, song: 1, saw, tap: { song: "constructor" } }),
      JSON.stringify({ type: "tap", at, song: 1, saw, tap: { song: "silencePad", with: {} } }),
      JSON.stringify({ type: "tap", at, song: 1, saw: null, tap: { song: "pause" } }),
      JSON.stringify({ type: "tap", at, song: 1, saw, tap: { list: "pick", with: "nadie" } }),
    ]) {
      host.said(1, odd);
    }
    one.hands.goTo(99);
    one.hands.goTo("length" as unknown as number);
    wait(50);
    expect(deckOf(first).taps).toEqual([]);
    expect(program.pick).not.toHaveBeenCalled();
    expect(host.guests).toHaveLength(1);
    one.close();
  });
});

describe("la mezcla desde otro equipo", () => {
  let mix: Mix;
  /** Con una perilla de cada uno en movimiento, no puede perderse lo que movió el otro. */
  const set = vi.fn((next: Mix) => {
    mix = next;
  });
  const levelIn = (from: Mix | null, id: string) =>
    [...(from?.groups ?? []), ...(from?.tracks ?? [])].find((one) => one.id === id)?.level;
  const open = (may = true) => {
    mix = freshMix(first, "app", 2);
    program.decks.set(first, new Deck(first));
    host.show(scene(first, { mix: { now: () => mix, set } }));
    const one = join();
    wait(200);
    if (may) host.allow("t1", true);
    wait(50);
    one.mix.watch(true);
    wait(50);
    return one;
  };
  const shown = (one: Follower) => one.mix.of(one.turn?.song);
  const move = (one: Follower, id: string, level: number) =>
    one.mix.set(change(shown(one) as Mix, id, { level }));

  it("se la ve como está, y solo se la mandan a quien la mira", () => {
    const one = open();
    expect(shown(one)).toEqual(mix);
    mix = change(mix, "bass", { level: 0.3 });
    wait(200);
    expect(levelIn(shown(one), "bass")).toBe(0.3);
    one.mix.watch(false);
    expect(shown(one)).toBeNull();
    wait(3000);
    sent = [];
    mix = change(mix, "bass", { level: 0.4 });
    wait(3000);
    expect(sent.filter(({ type }) => type !== "now")).toEqual([]);
    one.close();
  });

  it("sin permiso no se la muestran, y si se lo sacan deja de poder", () => {
    const one = open(false);
    wait(2000);
    expect(shown(one)).toBeNull();
    host.allow("t1", true);
    wait(1000);
    expect(shown(one)).toEqual(mix);
    host.allow("t1", false);
    move(one, "bass", 0.1);
    wait(200);
    expect(set).not.toHaveBeenCalled();
    sent = [];
    wait(3000);
    expect(sent.filter(({ type }) => type === "mix" || type === "levels")).toEqual([]);
    one.close();
  });

  it("la perilla se mueve en el momento, y no salta para atrás mientras viaja", () => {
    delay = 60;
    const one = open();
    wait(1000);
    const seen: (number | undefined)[] = [];
    for (let level = 100; level >= 20; level--) {
      move(one, "bass", level / 100);
      expect(levelIn(shown(one), "bass")).toBe(level / 100);
      wait(8);
    }
    for (let time = 0; time < 600; time += 8) {
      seen.push(levelIn(shown(one), "bass"));
      wait(8);
    }
    expect(new Set(seen)).toEqual(new Set([0.2]));
    expect(levelIn(mix, "bass")).toBe(0.2);
    // Se junta lo que se movió entre un mensaje y otro.
    expect(set.mock.calls.length).toBeLessThan(20);
    one.close();
  });

  it("dos personas pueden mover cosas distintas a la vez", () => {
    delay = 40;
    const one = open();
    wait(500);
    for (let step = 1; step <= 20; step++) {
      move(one, "bass", 1 - step / 40);
      mix = change(mix, "drums", { level: 1 - step / 40 });
      wait(16);
    }
    wait(500);
    expect([levelIn(mix, "bass"), levelIn(mix, "drums")]).toEqual([0.5, 0.5]);
    expect(shown(one)).toEqual(mix);
    one.close();
  });

  it("los medidores muestran lo que suena allá", () => {
    const one = open();
    wait(300);
    expect([one.mix.outputLevel(0), one.mix.outputLevel(1)]).toEqual([0, 0.5]);
    expect([one.mix.level({ id: "drums" }, 0), one.mix.level({ id: "drums" }, 1)]).toEqual([
      0.5, 0.75,
    ]);
    expect(one.mix.level({ id: "bass" }, 1)).toBe(0);
    // Si no cambia nada, no hay nada que contar.
    sent = [];
    wait(5000);
    expect(sent.filter(({ type }) => type === "levels")).toEqual([]);
    one.close();
  });

  it("si se corta, lo que se movió sin conexión no queda como si se hubiera hecho", () => {
    const one = open();
    wait(300);
    (sockets.get(1) as Wire).dead = true;
    move(one, "bass", 0.1);
    wait(12_000);
    expect(one.link).toBe("in");
    expect(shown(one)).toEqual(mix);
    expect(levelIn(shown(one), "bass")).toBe(1);
    move(one, "bass", 0.6);
    wait(300);
    expect(levelIn(mix, "bass")).toBe(0.6);
    expect(shown(one)).toEqual(mix);
    one.close();
  });

  it("si el wifi se tapa, lo que se junta para mandar no crece", () => {
    const one = open();
    // Lo que llega de este equipo se demora, y no se entera nadie.
    (sockets.get(1) as Wire).dead = true;
    let turn = 0;
    const drums = vi
      .spyOn(deckOf(first), "outputLevel")
      .mockImplementation(() => (turn++ % 100) / 100);
    sent = [];
    wait(6500);
    expect(drums).toHaveBeenCalled();
    // Con 64 en espera, el servidor corta la conexión.
    expect(sent.length).toBeLessThan(50);
    one.close();
  });

  it("al pasar de canción muestra la de la otra, y lo que venía viajando era para la de antes", () => {
    const one = open();
    wait(300);
    move(one, "bass", 0.1);
    let other = freshMix(second, "app", 2);
    const change = (next: Mix) => {
      other = next;
    };
    host.show(scene(second, { mix: { now: () => other, set: change } }));
    wait(100);
    expect(set).not.toHaveBeenCalled();
    expect(levelIn(other, "bass")).toBe(1);
    expect(one.song?.title).toBe("Otra");
    expect(shown(one)).toEqual(other);
    one.close();
  });
});
