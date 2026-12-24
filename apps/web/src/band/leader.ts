import { recall, remember } from "../ui/memory";
import { SharedClock } from "./clock";
import { Host } from "./host";
import { WRONG_CODE } from "./wire";

/**
 * Lo que la app de Android hace por la banda, y un navegador no puede: atender a los demás equipos del wifi.
 * Está en `BandBridge.java`. Lo que pasa con cada uno llega como un mensaje a la página: `joined 3 4821`,
 * `said 3 {…}` o `left 3`.
 */
export interface Server {
  /** Empieza a atender. Contesta en qué puerto, o 0 si no se pudo. */
  open(): number;
  close(): void;
  /** Con qué direcciones llegan los demás hasta acá, separadas por un espacio. */
  addresses(): string;
  send(who: number, message: string): void;
  drop(who: number, code: number): void;
  /** La hora que les da a los demás, en milisegundos. */
  clock(): number;
}

const SHARING = "banda: compartir";
const CODE = "banda: código";
/** Lo que se demora en contestar que el código no es: así no se pueden probar todos. En milisegundos. */
const DOUBT = 1000;
/** Cada cuánto se compara la hora de la página con la que se les da a los demás. */
const COMPARE = 10_000;
/** Entró de nuevo desde el mismo equipo: la conexión de antes no hace falta. */
const REPLACED = 4000;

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
  #port = 0;
  #failed = false;
  #addresses: readonly string[] = [];
  #code: string;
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

  #open() {
    remember(CODE, this.#code);
    this.#port = this.#server.open();
    this.#failed = this.#port === 0;
    this.#addresses = this.#read();
  }

  #close() {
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
    const [, what, id = "", text = ""] = /^(joined|said|left) (\d+) (.*)$/s.exec(news) ?? [];
    const who = Number(id);
    if (what === "joined") {
      if (text === this.#code) this.#let.add(who);
      else setTimeout(() => this.#server.drop(who, WRONG_CODE), DOUBT);
    } else if (what === "said" && this.#let.has(who)) this.host.said(who, text);
    else if (what === "left" && this.#let.delete(who)) this.host.left(who);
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

/** `null` donde no se puede: por ahora, en todos lados menos en la app de Android. */
export const leader = bandServer ? new Leader(bandServer) : null;
