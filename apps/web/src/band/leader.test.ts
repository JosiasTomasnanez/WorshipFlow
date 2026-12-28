import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { demoSong } from "../song/demo";
import { Leader } from "./leader";

/** La hora que les da a los demás el servidor, que no es la de la página. */
const AHEAD = 5_000_000;
const server = {
  open: vi.fn(() => 7070),
  close: vi.fn(),
  addresses: vi.fn(() => "192.168.0.12"),
  send: vi.fn((_who: number, _message: string) => {}),
  drop: vi.fn(),
  clock: vi.fn(() => performance.now() + AHEAD),
  find: vi.fn(),
  near: vi.fn(),
};
let hear: (news: string) => void;
const kept = new Map<string, string>();

beforeEach(() => {
  vi.useFakeTimers();
  vi.clearAllMocks();
  kept.clear();
  vi.stubGlobal("addEventListener", (_: string, listener: (event: { data: string }) => void) => {
    hear = (data) => listener({ data });
  });
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => kept.get(key) ?? null,
    setItem: (key: string, value: string) => kept.set(key, value),
  });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const hello = (who: number, token = `t${who}`) =>
  hear(`said ${who} ${JSON.stringify({ type: "hello", token, name: "Ana", device: "Celu" })}`);
const names = (leader: Leader) => leader.host.guests.map(({ id }) => id);

describe("compartir", () => {
  it("empieza apagado, y lo que se elija queda para la próxima", () => {
    const leader = new Leader(server);
    expect([leader.on, leader.addresses]).toEqual([false, []]);
    expect(server.open).not.toHaveBeenCalled();
    // Lo que hubiera quedado de una página de antes, se corta.
    expect(server.close).toHaveBeenCalledOnce();
    leader.share(true);
    expect([leader.on, leader.addresses]).toEqual([true, ["192.168.0.12:7070"]]);

    const next = new Leader(server);
    expect([next.on, next.code]).toEqual([true, leader.code]);
    next.share(false);
    expect([next.on, new Leader(server).on]).toEqual([false, false]);
  });

  it("si el equipo no puede, lo dice", () => {
    server.open.mockReturnValueOnce(0);
    const leader = new Leader(server);
    leader.share(true);
    expect([leader.on, leader.failed, leader.addresses]).toEqual([false, true, []]);
    leader.share(true);
    expect([leader.on, leader.failed]).toEqual([true, false]);
  });

  it("en una compu la respuesta llega después, y si se arrepintieron no cuenta", () => {
    server.open.mockReturnValue(null as never);
    const leader = new Leader(server);
    const changed = vi.fn();
    leader.subscribe(changed);
    leader.share(true);
    expect([leader.on, leader.failed]).toEqual([false, false]);
    hear("opened 7071 192.168.0.12");
    expect([leader.on, leader.addresses]).toEqual([true, ["192.168.0.12:7071"]]);
    expect(changed).toHaveBeenCalledTimes(2);
    // Se cortó.
    hear("opened 0 ");
    expect([leader.on, leader.failed, leader.addresses]).toEqual([false, true, []]);
    leader.share(false);
    hear("opened 7071 192.168.0.12");
    expect([leader.on, leader.failed]).toEqual([false, false]);
    server.open.mockReturnValue(7070);
  });

  it("al conectarse a otro wifi cambia la dirección", () => {
    const leader = new Leader(server);
    leader.share(true);
    const changed = vi.fn();
    leader.subscribe(changed);
    leader.refresh();
    expect(changed).not.toHaveBeenCalled();
    server.addresses.mockReturnValueOnce("10.0.0.4 192.168.43.1");
    leader.refresh();
    expect(leader.addresses).toEqual(["10.0.0.4:7070", "192.168.43.1:7070"]);
    server.addresses.mockReturnValueOnce("");
    leader.refresh();
    expect(leader.addresses).toEqual([]);
    expect(changed).toHaveBeenCalledTimes(2);
  });
});

describe("el código", () => {
  it("son cuatro números, y con otro no se llega a nada", () => {
    const leader = new Leader(server);
    leader.share(true);
    expect(leader.code).toMatch(/^\d{4}$/);
    const wrong = leader.code === "1234" ? "4321" : "1234";
    for (const code of [wrong, "", `${leader.code} `]) hear(`joined 1 ${code}`);
    hello(1);
    expect(names(leader)).toEqual([]);
    expect(server.drop).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1000);
    expect(server.drop).toHaveBeenCalledWith(1, 4001);
    expect(server.send).not.toHaveBeenCalled();
  });

  it("con el que es, entra y se le cuenta lo que hay", () => {
    const leader = new Leader(server);
    leader.share(true);
    hear(`joined 7 ${leader.code}`);
    hello(7);
    expect(names(leader)).toEqual([7]);
    expect(server.send.mock.calls.every(([who]) => who === 7)).toBe(true);
    const types = server.send.mock.calls.map(([, message]) => JSON.parse(message).type);
    expect(types).toEqual(expect.arrayContaining(["you", "turn"]));
    hear("left 7 ");
    expect(names(leader)).toEqual([]);
  });

  it("al cambiarlo salen todos, y el de antes ya no sirve", () => {
    const leader = new Leader(server);
    leader.share(true);
    const before = leader.code;
    hear(`joined 1 ${before}`);
    hello(1);
    leader.renew();
    expect(leader.code).not.toBe(before);
    expect(server.drop).toHaveBeenCalledWith(1, 4001);
    hear("left 1 ");
    hear(`joined 2 ${before}`);
    hello(2);
    expect(names(leader)).toEqual([]);
    expect(new Leader(server).code).toBe(leader.code);
  });

  it("si entra dos veces el mismo equipo, queda la última", () => {
    const leader = new Leader(server);
    leader.share(true);
    for (const who of [1, 2]) {
      hear(`joined ${who} ${leader.code}`);
      hello(who, "igual");
    }
    expect(server.drop).toHaveBeenCalledWith(1, 4000);
    hear("left 1 ");
    expect(names(leader)).toEqual([2]);
  });
});

it("lo que se anuncia lleva la hora del servidor", () => {
  const leader = new Leader(server);
  leader.share(true);
  hear(`joined 1 ${leader.code}`);
  hello(1);
  const song = demoSong("short");
  const status = { ...{ phase: "playing", position: 0, time: 0 }, pending: null };
  const shown = { status, heard: 0, intent: {}, still: false, time: 0 };
  const program = {
    ...{ at: 0, next: null, previous: null, pass: "wait", hurrying: false, trouble: null },
    ...{ running: false, sounding: true, opened: () => ({ stage: { view: () => {}, shown } }) },
  };
  leader.host.show({ song, program } as never);
  const messages = server.send.mock.calls.map(([, message]) => JSON.parse(message));
  const now = messages.find(({ type }) => type === "now");
  expect(Math.abs(now.at - (performance.now() + AHEAD))).toBeLessThan(1);
});

describe("dar canciones", () => {
  const ask = '{"type":"songs"}';
  const lender = { asked: vi.fn(), left: vi.fn() };

  it("solo a quien puso el código, y solo mientras está abierta la pantalla", () => {
    const leader = new Leader(server);
    leader.share(true);
    hear(`joined 3 ${leader.code}`);
    hear(`said 3 ${ask}`);
    expect(server.send).toHaveBeenCalledWith(3, '{"type":"closed"}');
    leader.lend(lender);
    hear(`said 4 ${ask}`);
    expect(lender.asked).not.toHaveBeenCalled();
    hear(`said 3 ${ask}`);
    expect(lender.asked).toHaveBeenCalledWith(3, { type: "songs" }, expect.any(Function));
    // No es uno que mira.
    expect(names(leader)).toEqual([]);
    hear("left 3 ");
    expect(lender.left).toHaveBeenCalledWith(3);
  });

  it("si no estaba compartiendo, comparte solo mientras tanto", () => {
    const leader = new Leader(server);
    leader.lend(lender);
    expect(leader.on).toBe(true);
    leader.lend(null);
    expect(leader.on).toBe(false);
    leader.share(true);
    leader.lend(lender);
    leader.lend(null);
    expect(leader.on).toBe(true);
  });
});
