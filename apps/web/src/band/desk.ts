import { SharedClock } from "./clock";
import type { Server } from "./leader";
import { REPLACED } from "./wire";

/** Cada cuánto le pregunta la hora al programa. También es la señal de que la página sigue abierta. */
const ASK = 2000;
const TRY_AGAIN = 500;

type Line = Pick<WebSocket, "send" | "close" | "readyState" | "addEventListener">;

const connect = (): Line => new WebSocket(`ws://${location.host}/desk`);

/**
 * El programa de la compu, que atiende a los demás equipos del wifi por esta página. Se le habla por una conexión, un
 * renglón por pedido. Está en `crates/wf-desk`, y lo que cuenta de cada equipo lo escucha `Leader`, igual que en Android.
 */
export class Desk implements Server {
  readonly #connect: () => Line;
  readonly #tell: (news: string) => void;
  readonly #clock = new SharedClock();
  #line: Line | null = null;
  #sharing = false;
  #addresses = "";
  /** Los que están conectados, para despedirlos si se corta. */
  readonly #here = new Set<string>();

  constructor(connecting = connect, tell = (news: string) => postMessage(news, location.origin)) {
    this.#connect = connecting;
    this.#tell = tell;
    this.#call();
    setInterval(() => this.#ask(), ASK);
  }

  #call() {
    const line = this.#connect();
    line.addEventListener("open", () => {
      this.#line = line;
      // La hora va primero: cuando entre el primero ya se sabe.
      for (let times = 0; times < 5; times++) this.#ask();
      if (this.#sharing) this.#say("open");
    });
    line.addEventListener("message", ({ data }) => this.#hear(String(data)));
    line.addEventListener("close", ({ code }) => {
      if (this.#line === line) this.#line = null;
      for (const who of this.#here) this.#hear(`left ${who} `);
      if (this.#sharing) this.#tell("opened 0 ");
      // La app quedó abierta en otra ventana: la que dirige es esa.
      if (code !== REPLACED) setTimeout(() => this.#call(), TRY_AGAIN);
    });
  }

  #say(order: string) {
    this.#line?.send(order);
  }

  #ask() {
    this.#say(`t ${performance.now()}`);
  }

  #hear(news: string) {
    const back = performance.now();
    const [what, ...rest] = news.split(" ");
    if (what === "t")
      return this.#clock.add({ sent: Number(rest[0]), there: Number(rest[1]), back });
    if (what === "addresses") this.#addresses = rest.join(" ");
    else {
      const [who = ""] = rest;
      if (what === "joined") this.#here.add(who);
      if (what === "left") this.#here.delete(who);
      if (what === "opened") this.#addresses = rest.slice(1).join(" ");
      this.#tell(news);
    }
  }

  /** Contesta después, con «opened». */
  open() {
    this.#sharing = true;
    this.#say("open");
    return null;
  }

  close() {
    this.#sharing = false;
    this.#say("close");
  }

  /** Las últimas que dijo. De paso, vuelve a preguntar. */
  addresses() {
    this.#say("addresses");
    return this.#addresses;
  }

  send(who: number, message: string) {
    this.#say(`send ${who} ${message}`);
  }

  drop(who: number, code: number) {
    this.#say(`drop ${who} ${code}`);
  }

  clock() {
    return performance.now() + (this.#clock.ahead ?? 0);
  }

  find() {
    this.#say("find");
  }

  /** Una compu ya va por donde tiene que ir. */
  near() {}
}
