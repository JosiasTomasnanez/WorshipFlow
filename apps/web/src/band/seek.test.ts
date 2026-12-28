import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { seek } from "./seek";

/** Los que hay en el wifi, con su código. Los que no tienen no atienden. */
let around: Record<string, string | null> = {};
let hear = (_: string) => {};
const server = {
  near: vi.fn(),
  find: vi.fn(() => {
    setTimeout(() => hear(`found ${Object.keys(around).join(" ")}`), 800);
  }),
};
const dialed: string[] = [];

/** Como el que dirige: al que trae otro código lo corta un segundo después. */
function connect(host: string, code: string) {
  dialed.push(host);
  const socket = {
    onopen: null as (() => void) | null,
    onclose: null as (() => void) | null,
    close: vi.fn(),
  };
  if (around[host]) {
    setTimeout(() => socket.onopen?.(), 60);
    if (around[host] !== code) setTimeout(() => socket.onclose?.(), 1100);
  }
  return socket;
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.clearAllMocks();
  dialed.length = 0;
  vi.stubGlobal("addEventListener", (_: string, listener: (event: { data: string }) => void) => {
    hear = (data) => listener({ data });
  });
  vi.stubGlobal("removeEventListener", () => {
    hear = () => {};
  });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

async function find(code: string, options = {}) {
  const found = seek(code, { from: server, connect, ...options });
  await vi.runAllTimersAsync();
  return found;
}

describe("encontrar al que dirige", () => {
  it("con uno solo no hace falta averiguar nada", async () => {
    around = { "192.168.0.12:7070": "4821" };
    expect(await find("4821")).toEqual({ host: "192.168.0.12:7070" });
    expect(dialed).toEqual([]);
    // Mientras se lo busca va por el wifi, y después queda como estaba.
    expect(server.near.mock.calls).toEqual([[true], [false]]);
  });

  it("si hay varios, el que tiene ese código", async () => {
    around = { "10.0.0.2:7070": "1111", "10.0.0.3:7070": null, "10.0.0.4:7071": "4821" };
    expect(await find("4821")).toEqual({ host: "10.0.0.4:7071" });
    expect(await find("9999")).toEqual({ problem: "code" });
  });

  it("volviendo a buscar al de antes, otro no sirve aunque esté solo", async () => {
    around = { "10.0.0.2:7070": "1111" };
    expect(await find("4821", { sure: true })).toEqual({ problem: "code" });
    around = { "10.0.0.9:7070": "4821" };
    expect(await find("4821", { sure: true })).toEqual({ host: "10.0.0.9:7070" });
  });

  it("dice que no hay nadie, también si el equipo no contesta o si no puede buscar", async () => {
    around = {};
    expect(await find("4821")).toEqual({ problem: "nobody" });
    server.find.mockImplementationOnce(() => {});
    expect(await find("4821")).toEqual({ problem: "nobody" });
    expect(await seek("4821", { from: null })).toEqual({ problem: "nobody" });
  });
});
