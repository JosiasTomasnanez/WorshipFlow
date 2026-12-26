import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Desk } from "./desk";
import { REPLACED } from "./wire";

/** Una conexión de mentira: guarda lo que se le dice, y se le puede hacer decir algo. */
class Line {
  readonly said: string[] = [];
  readonly readyState = 1;
  readonly #ears = new Map<string, (event: never) => void>();
  addEventListener(what: string, ear: (event: never) => void) {
    this.#ears.set(what, ear);
  }
  send(order: string) {
    this.said.push(order);
  }
  close() {}
  happen(what: string, event: object = {}) {
    this.#ears.get(what)?.(event as never);
  }
  tell(news: string) {
    this.happen("message", { data: news });
  }
  /** Lo que pidió, sin las preguntas por la hora. */
  get orders() {
    return this.said.filter((order) => !order.startsWith("t "));
  }
}

let lines: Line[];
let news: string[];
const last = () => lines.at(-1) as Line;
const start = () =>
  new Desk(
    () => {
      lines.push(new Line());
      return last() as unknown as WebSocket;
    },
    (one) => news.push(one),
  );

beforeEach(() => {
  vi.useFakeTimers();
  [lines, news] = [[], []];
});
afterEach(() => vi.useRealTimers());

describe("el programa de la compu", () => {
  it("contesta después en qué puerto quedó y con qué direcciones", () => {
    const desk = start();
    last().happen("open");
    expect(desk.open()).toBeNull();
    expect(last().orders).toEqual(["open"]);
    last().tell("opened 7070 192.168.0.12 10.0.0.4");
    expect(news).toEqual(["opened 7070 192.168.0.12 10.0.0.4"]);
    expect(desk.addresses()).toBe("192.168.0.12 10.0.0.4");
    // Cambió de wifi. Se entera la próxima vez que pregunta, y a la página no le llega como noticia.
    last().tell("addresses 10.0.0.9");
    expect(desk.addresses()).toBe("10.0.0.9");
    expect(news).toHaveLength(1);
  });

  it("si se pide antes de que esté conectado, se pide al conectarse", () => {
    const desk = start();
    desk.open();
    expect(last().orders).toEqual([]);
    last().happen("open");
    expect(last().orders).toEqual(["open"]);
  });

  it("lleva y trae lo de cada equipo", () => {
    const desk = start();
    last().happen("open");
    desk.send(3, '{"type":"uno dos"}');
    desk.drop(3, 4001);
    expect(last().orders).toEqual(['send 3 {"type":"uno dos"}', "drop 3 4001"]);
    last().tell("said 3 hola a todos");
    expect(news).toEqual(["said 3 hola a todos"]);
  });

  it("da la hora del programa, que es la que ven los demás", () => {
    const desk = start();
    last().happen("open");
    const sent = Number(last().said[0]?.slice(2));
    last().tell(`t ${sent} ${sent + 5000}`);
    expect(desk.clock() - performance.now()).toBeCloseTo(5000, 0);
  });

  it("si el programa se corta, los que estaban se van, y al volver se comparte de nuevo", () => {
    const desk = start();
    last().happen("open");
    desk.open();
    last().tell("opened 7070 192.168.0.12");
    last().tell("joined 1 4821");
    last().tell("joined 2 4821");
    last().tell("left 1 ");
    news = [];
    last().happen("close", { code: 1006 });
    expect(news).toEqual(["left 2 ", "opened 0 "]);
    vi.advanceTimersByTime(600);
    expect(lines).toHaveLength(2);
    last().happen("open");
    expect(last().orders).toEqual(["open"]);
  });

  it("si la app se abrió en otra ventana, no vuelve a entrar: dirige la otra", () => {
    start();
    last().happen("open");
    last().happen("close", { code: REPLACED });
    vi.advanceTimersByTime(60_000);
    expect(lines).toHaveLength(1);
  });
});
