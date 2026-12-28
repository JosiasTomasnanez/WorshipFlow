import type { Lender } from "../copy/lender";
import { type Answer, readAsk } from "../copy/pass";
import { recall, remember } from "../ui/memory";
import { ON_DESK } from "../ui/shell";
import { SharedClock } from "./clock";
import { Desk } from "./desk";
import { Host } from "./host";
import { REPLACED, WRONG_CODE } from "./wire";

/**
 * Lo que un navegador no puede hacer por la banda: atender a los demás equipos del wifi. En la app de Android está en
 * `BandBridge.java`, y en una compu lo hace el programa, por `desk.ts`. Lo que pasa con cada uno llega como un mensaje a
 * la página: `joined 3 4821`, `said 3 {…}` o `left 3`.
 */
export interface Server {
  /**
   * Empieza a atender. Contesta en qué puerto, o 0 si no se pudo. Con `null`, la respuesta llega después, como un
   * mensaje: `opened 7070 192.168.0.12`.
   */
  open(): number | null;
  close(): void;
  /** Con qué direcciones llegan los demás hasta acá, separadas por un espacio. */
  addresses(): string;
  send(who: number, message: string): void;
  drop(who: number, code: number): void;
  /** La hora que les da a los demás, en milisegundos. */
  clock(): number;
  /** Quién dirige en este wifi. La respuesta llega como un mensaje: `found 192.168.0.12:7070`. */
  find(): void;
  /** Lo que se le pida a otro equipo va por el wifi, aunque ese wifi no tenga internet. */
  near(on: boolean): void;
}

/** Piden canciones, y acá no abrieron la pantalla para darlas. */
const NOT_NOW = JSON.stringify({ type: "closed" } satisfies Answer);

const SHARING = "banda: compartir";
const CODE = "banda: código";
/** Lo que se demora en contestar que el código no es: así no se pueden probar todos. En milisegundos. */
const DOUBT = 1000;
/** Cada cuánto se compara la hora de la página con la que se les da a los demás. */
const COMPARE = 10_000;

const newCode = () => {
  const [number = 0] = crypto.getRandomValues(new Uint32Array(1));
  return String(number % 10_000).padStart(4, "0");
};

/** Comparte la pantalla de este equipo con los que estén en el mismo wifi. */
export class Leader {
  readonly host: Host;
  readonly #server: Server;
  readonly #clock = new SharedClock();
  /** Los que pusieron bien el código. */
  readonly #let = new Set<number>();
  #compared = Number.NEGATIVE_INFINITY;
  /** Lo que se pidió. Lo que contesta el programa de la compu puede llegar cuando ya se arrepintieron. */
  #wanted = false;
  #port = 0;
  #failed = false;
  #addresses: readonly string[] = [];
  #code: string;
  /** El que da las canciones de este equipo, mientras tienen abierta la pantalla para eso. */
  #lender: Pick<Lender, "asked" | "left"> | null = null;
  readonly #listeners = new Set<() => void>();
  #version = 0;

  constructor(server: Server) {
    this.#server = server;
    this.host = new Host(
      {
        send: (to, message) => server.send(to, message),
        drop: (who) => server.drop(who, REPLACED),
      },
      () => this.#time(),
    );
    this.host.subscribe(() => this.#tell());
    const code = recall(CODE);
    this.#code = typeof code === "string" && /^\d{4}$/.test(code) ? code : newCode();
    addEventListener("message", ({ data }) => this.#hear(String(data)));
    if (recall(SHARING) === true) this.#open();
    // Si la página se cargó de nuevo, el de antes seguía atendiendo.
    else server.close();
  }

  readonly subscribe = (listener: () => void) => {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  };
  readonly version = () => this.#version;

  #tell() {
    this.#version++;
    for (const listener of this.#listeners) listener();
  }

  /** Está compartiendo. */
  get on(): boolean {
    return this.#port > 0;
  }

  /** Quisieron compartir, y no se pudo. */
  get failed(): boolean {
    return this.#failed;
  }

  get code(): string {
    return this.#code;
  }

  /** Lo que tienen que escribir en el navegador, de lo más probable a lo menos. Sin red no hay nada. */
  get addresses(): readonly string[] {
    return this.#addresses.map((address) => `${address}:${this.#port}`);
  }

  /** Prende o apaga, y queda así para la próxima vez que se abra la app. */
  share(on: boolean) {
    remember(SHARING, on);
    if (on) this.#open();
    else this.#close();
    this.#tell();
  }

  /** Atiende a los que vienen a buscar canciones. Con `null`, ya no: y si no estaba compartiendo, deja de atender. */
  lend(lender: Pick<Lender, "asked" | "left"> | null) {
    this.#lender = lender;
    if (lender && !this.on) this.#open();
    else if (!lender && recall(SHARING) !== true) this.#close();
    this.#tell();
  }

  #open() {
    remember(CODE, this.#code);
    this.#wanted = true;
    const port = this.#server.open();
    if (port !== null) this.#opened(port);
  }

  #opened(port: number) {
    this.#port = port;
    this.#failed = port === 0;
    this.#addresses = this.#read();
  }

  #close() {
    this.#wanted = false;
    this.#server.close();
    this.#port = 0;
    this.#failed = false;
    this.#addresses = [];
  }

  #read(): readonly string[] {
    return this.on ? this.#server.addresses().split(" ").filter(Boolean) : [];
  }

  /** Puede que se haya conectado recién ahora, o a otro wifi. */
  readonly refresh = () => {
    const now = this.#read();
    if (now.join() === this.#addresses.join()) return;
    this.#addresses = now;
    this.#tell();
  };

  /** Salen todos, y para volver a entrar necesitan el código nuevo. */
  renew() {
    const before = this.#code;
    while (this.#code === before) this.#code = newCode();
    remember(CODE, this.#code);
    for (const who of this.#let) this.#server.drop(who, WRONG_CODE);
    this.#tell();
  }

  /** Va en cada cuadro de pantalla, mientras hay una canción abierta. */
  tick() {
    this.host.tick();
  }

  #hear(news: string) {
    const [, what, id = "", text = ""] = /^(opened|joined|said|left) (\d+) (.*)$/s.exec(news) ?? [];
    const who = Number(id);
    if (what === "opened") {
      if (this.#wanted) this.#opened(who);
      this.#tell();
    } else if (what === "joined") {
      if (text === this.#code) this.#let.add(who);
      else setTimeout(() => this.#server.drop(who, WRONG_CODE), DOUBT);
    } else if (what === "said" && this.#let.has(who)) this.#said(who, text);
    else if (what === "left" && this.#let.delete(who)) {
      this.#lender?.left(who);
      this.host.left(who);
    }
  }

  #said(who: number, text: string) {
    const ask = readAsk(text);
    const send = (message: string) => this.#server.send(who, message);
    if (!ask) this.host.said(who, text);
    else if (this.#lender) this.#lender.asked(who, ask, send);
    else send(NOT_NOW);
  }

  /** La hora que comparten todos. La página y el servidor están en el mismo equipo: difieren siempre en lo mismo. */
  #time(): number {
    const now = performance.now();
    if (now - this.#compared > COMPARE) {
      this.#compared = now;
      for (let times = 0; times < 3; times++) {
        const sent = performance.now();
        const there = this.#server.clock();
        this.#clock.add({ sent, there, back: performance.now() });
      }
    }
    return performance.now() + (this.#clock.ahead ?? 0);
  }
}

const { bandServer } = globalThis as { bandServer?: Server };

export const server = bandServer ?? (ON_DESK ? new Desk() : null);

/** `null` donde no se puede: en un navegador común. */
export const leader = server && new Leader(server);
