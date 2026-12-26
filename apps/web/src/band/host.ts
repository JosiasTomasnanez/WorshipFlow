import type { Lineup } from "../live/lineup";
import type { Mix } from "../live/mix";
import type { Program } from "../live/program";
import type { Song } from "../song/demo";
import { recall, remember } from "../ui/memory";
import { Announcer } from "./announcer";
import { Consoles } from "./consoles";
import { shifted } from "./shift";
import { type ListTap, obey } from "./taps";
import { type Down, LISTED, lightList, readUp, type Turn, type Up } from "./wire";

/** Lo que está en escena en este equipo. */
export interface Scene {
  song: Song;
  /** En qué orden va, si no es el de siempre. */
  order?: string | undefined;
  /** El repertorio del que es parte. */
  lineup?: Lineup | undefined;
  program: Pick<Program, (typeof LISTED)[number] | ListTap | "opened">;
  /** La mezcla, y cómo se la cambia. Se pregunta cada vez: puede haber cambiado sin que se dibuje. */
  mix?: { now: () => Mix; set: (mix: Mix) => void };
}

/** Por dónde salen los mensajes. Cada equipo es un número. */
export interface Line {
  send(to: number, message: string): void;
  drop(who: number): void;
}

/** Alguien que está mirando. */
export interface Guest {
  id: number;
  /** El mismo cada vez que entra desde ese equipo. */
  token: string;
  name: string;
  /** Desde qué entra, para reconocerlo si no puso el nombre. */
  device: string;
  /** Puede manejar la música desde ahí. */
  may: boolean;
  /** Pidió manejar, y todavía no le contestaron. */
  wishes: boolean;
}

/** Un toque que tardó más que esto en llegar era para otro momento. En milisegundos. */
const LATE = 800;
/** Una perilla sigue siendo para lo mismo aunque tarde bastante más. */
const LATE_SHIFT = 3000;
/** De cuántos equipos se recuerda que pueden manejar. */
const MOST = 60;
const MEMORY = "banda: pueden manejar";

const trusted = () => {
  const saved = recall(MEMORY);
  return new Set(Array.isArray(saved) ? saved.filter((one) => typeof one === "string") : []);
};

/** El equipo que dirige: quiénes lo siguen, qué les muestra y qué puede hacer cada uno. */
export class Host {
  readonly #line: Line;
  /** La hora del reloj compartido, en milisegundos. */
  readonly #clock: () => number;
  readonly #announcer = new Announcer();
  readonly #trusted = trusted();
  readonly #consoles = new Consoles();
  #guests: readonly Guest[] = [];
  #scene: Scene | null = null;
  /** Lo último que se dijo de cada cosa, para quien llegue después. */
  readonly #told = new Map<string, string>();
  readonly #numbers = new WeakMap<Song, number>();
  #count = 0;
  #lineup: Lineup | null = null;
  readonly #listeners = new Set<() => void>();
  #version = 0;

  constructor(line: Line, clock: () => number) {
    this.#line = line;
    this.#clock = clock;
  }

  readonly subscribe = (listener: () => void) => {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  };
  /** Cambia cuando alguien entra, se va o pide algo. */
  readonly version = () => this.#version;

  /** Los que están mirando, en el orden en que llegaron. */
  get guests(): readonly Guest[] {
    return this.#guests;
  }

  #update(guests: readonly Guest[]) {
    this.#guests = guests;
    // Quien vuelva a entrar recibe lo de ese momento, y no lo que quedó de antes.
    if (guests.length === 0) this.#told.clear();
    this.#version++;
    for (const listener of this.#listeners) listener();
  }

  /** Lo que hay para mostrar. Con `null` no hay ninguna canción abierta. */
  show(scene: Scene | null) {
    this.#scene = scene;
    this.tick();
  }

  left(id: number) {
    this.#consoles.close(id);
    this.#update(this.#guests.filter((guest) => guest.id !== id));
  }

  /** Deja o no deja manejar a ese equipo, ahora y las próximas veces. */
  allow(token: string, may: boolean) {
    this.#trusted.delete(token);
    if (may) this.#trusted.add(token);
    else
      for (const guest of this.#guests) if (guest.token === token) this.#consoles.close(guest.id);
    remember(MEMORY, [...this.#trusted].slice(-MOST));
    this.#change((guest) => guest.token === token, { may, wishes: false });
  }

  #change(which: (guest: Guest) => boolean, news: Partial<Guest>) {
    const changed = this.#guests.map((guest) => (which(guest) ? { ...guest, ...news } : guest));
    this.#update(changed);
    for (const guest of changed) if (which(guest)) this.#answer(guest);
  }

  #answer({ id, may, wishes }: Guest) {
    this.#send(id, { type: "you", may, wishes });
  }

  /** Lo que llega de otro equipo. */
  said(id: number, message: string) {
    const up = readUp(message);
    const guest = this.#guests.find((one) => one.id === id);
    if (up?.type === "hello") this.#welcome(id, up);
    else if (!up || !guest) return;
    else if (up.type === "wish") {
      this.#change((one) => one.id === id, { wishes: up.on && !guest.may });
    } else if (!guest.may) return;
    else if (up.type === "mixing") this.#consoles.keep(id, this.#clock());
    else if (up.type === "shift") this.#move(id, up);
    else this.#carryOut(up);
  }

  #welcome(id: number, { token, name, device }: Extract<Up, { type: "hello" }>) {
    // Si se le cortó, la conexión de antes puede tardar en darse cuenta.
    const before = this.#guests.filter((guest) => guest.token === token && guest.id !== id);
    for (const guest of before) this.#line.drop(guest.id);
    const may = this.#trusted.has(token);
    // Cambiarse el nombre, o que se corte un segundo, no borra lo que pidió.
    const wishes = !may && this.#guests.some((one) => one.token === token && one.wishes);
    const guest = { id, token, name, device, may, wishes };
    const others = this.#guests.filter((one) => one.token !== token && one.id !== id);
    this.#update([...others, guest]);
    this.#answer(guest);
    for (const message of this.#told.values()) this.#line.send(id, message);
    this.#announcer.forget();
    this.tick();
  }

  #carryOut({ at, song, saw, tap }: Extract<Up, { type: "tap" }>) {
    const scene = this.#scene;
    const took = this.#clock() - at;
    if (!scene || song !== this.#numbers.get(scene.song) || !(Math.abs(took) < LATE)) return;
    const { program, lineup } = scene;
    const stage = program.opened(scene.song)?.stage ?? null;
    obey(tap, saw, { stage, program, rows: lineup?.rows ?? [] });
    this.tick();
  }

  #move(id: number, { at, song, number, shift }: Extract<Up, { type: "shift" }>) {
    this.#consoles.got(id, number);
    const { mix, song: here } = this.#scene ?? {};
    const took = this.#clock() - at;
    if (!mix || !here || song !== this.#numbers.get(here)) return;
    if (Math.abs(took) < LATE_SHIFT) mix.set(shifted(mix.now(), shift));
  }

  /** Cuenta lo que haya cambiado. Va en cada cuadro de pantalla: casi siempre no hay nada que decir. */
  tick() {
    if (this.#guests.length === 0) return;
    const scene = this.#scene;
    const lineup = scene?.lineup ?? null;
    if (lineup !== this.#lineup || !this.#told.has("list")) {
      this.#lineup = lineup;
      this.#tell("list", { type: "list", lineup: lineup && lightList(lineup) });
    }
    if (!scene) return this.#tell("turn", NOTHING);

    const { song, order, program } = scene;
    const number = this.#give(song);
    const next = program.next === null ? null : lineup?.rows[program.next]?.song;
    this.#forgetBut([number, next ? this.#give(next) : number]);
    const stage = program.opened(song)?.stage;
    const listed = Object.fromEntries(LISTED.map((name) => [name, program[name]]));
    const turn = { type: "turn", song: number, order, ready: Boolean(stage), ...listed } as Turn;
    this.#tell("turn", turn);
    if (scene.mix) {
      const send = (to: number, news: Down) => this.#send(to, news);
      this.#consoles.tell(this.#clock(), number, scene.mix.now(), stage ?? null, send);
    }
    if (!stage) return;
    stage.view();
    const now =
      stage.shown && this.#announcer.next(stage.shown, song.timeline, number, this.#clock());
    if (now) this.#tell(null, now);
  }

  /** El número de esa canción. Si los demás no la tienen, se la manda. */
  #give(song: Song): number {
    const number = this.#numbers.get(song) ?? ++this.#count;
    this.#numbers.set(song, number);
    const key = `song ${number}`;
    // Las pistas son de este equipo: los demás no tienen con qué tocarlas.
    if (!this.#told.has(key))
      this.#tell(key, { type: "song", number, song: { ...song, stems: [] } });
    return number;
  }

  #forgetBut(numbers: readonly number[]) {
    for (const key of this.#told.keys()) {
      if (key.startsWith("song ") && !numbers.includes(Number(key.slice(5))))
        this.#told.delete(key);
    }
  }

  /** Se lo dice a todos, si no lo sabían. Lo que no lleva nombre cambia todo el tiempo. */
  #tell(name: string | null, news: Down) {
    const message = JSON.stringify(news);
    if (name && this.#told.get(name) === message) return;
    if (name) this.#told.set(name, message);
    for (const { id } of this.#guests) this.#line.send(id, message);
  }

  #send(to: number, news: Down) {
    this.#line.send(to, JSON.stringify(news));
  }
}

/** No hay ninguna canción abierta. */
const NOTHING: Turn = {
  ...{ type: "turn", song: null, ready: false, at: 0, next: null, previous: null, pass: "wait" },
  ...{ hurrying: false, trouble: null, running: false, sounding: false },
};
