import { afterEach, beforeEach, expect, it, vi } from "vitest";

/** El que guarda la app, visto desde la página. */
class FakeWorker extends EventTarget {
  state = "installing";
  /** Para contestarle a la app cuando pregunta si está todo. */
  asked: MessagePort[] = [];

  postMessage(_: null, ports: MessagePort[]) {
    this.asked.push(...ports);
  }

  become(state: string) {
    this.state = state;
    this.dispatchEvent(new Event("statechange"));
  }
}

let page: EventTarget;
let register: ReturnType<typeof vi.fn>;

beforeEach(() => {
  vi.useFakeTimers();
  vi.resetModules();
  vi.stubEnv("DEV", false);
  page = new EventTarget();
  register = vi.fn();
  vi.stubGlobal("addEventListener", page.addEventListener.bind(page));
  vi.stubGlobal(
    "document",
    Object.assign(new EventTarget(), { readyState: "loading", visibilityState: "visible" }),
  );
  vi.stubGlobal("navigator", { serviceWorker: { register } });
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

const settle = () => vi.advanceTimersByTimeAsync(0);

/** Abre la app, y deja que pida guardarse. */
async function open() {
  const { offline } = await import("./offline");
  expect(offline()).toBe("saving");
  expect(register).not.toHaveBeenCalled();
  page.dispatchEvent(new Event("load"));
  await settle();
  return offline;
}

it("la primera vez espera a que se guarde entera", async () => {
  const worker = new FakeWorker();
  register.mockResolvedValue({ active: null, installing: worker });
  const offline = await open();
  expect(offline()).toBe("saving");
  worker.become("installed");
  expect(offline()).toBe("saving");
  worker.become("activated");
  expect(offline()).toBe("yes");
});

it("si se corta lo dice, y al volver internet se guarda sola", async () => {
  const [cut, whole] = [new FakeWorker(), new FakeWorker()];
  register.mockResolvedValueOnce({ active: null, installing: cut });
  register.mockResolvedValueOnce({ active: null, installing: whole });
  const offline = await open();
  cut.become("redundant");
  expect(offline()).toBe("no");
  page.dispatchEvent(new Event("online"));
  await settle();
  expect(offline()).toBe("saving");
  whole.become("activated");
  expect(offline()).toBe("yes");
  // Ya guardada no hay nada más que pedir.
  page.dispatchEvent(new Event("online"));
  expect(register).toHaveBeenCalledTimes(2);
});

it("si falla con internet insiste sola, cada vez más espaciado", async () => {
  register.mockRejectedValue(new TypeError("no arrancó"));
  const offline = await open();
  const waits = [2, 8, 32, 128, 512, 1800, 1800];
  for (const [n, seconds] of waits.entries()) {
    await vi.advanceTimersByTimeAsync(seconds * 1000 - 1);
    expect(register).toHaveBeenCalledTimes(n + 1);
    await vi.advanceTimersByTimeAsync(1);
    expect(register).toHaveBeenCalledTimes(n + 2);
    expect(offline()).toBe("no");
  }
  // Volvió internet: no se queda esperando media hora.
  page.dispatchEvent(new Event("online"));
  await settle();
  const worker = new FakeWorker();
  register.mockResolvedValue({ active: null, installing: worker });
  await vi.advanceTimersByTimeAsync(2000);
  worker.become("activated");
  expect(offline()).toBe("yes");
  await vi.advanceTimersByTimeAsync(3_600_000);
  expect(register).toHaveBeenCalledTimes(waits.length + 3);
});

it("con una versión guardada anda aunque no haya internet para buscar otra", async () => {
  register.mockResolvedValue({ active: new FakeWorker(), installing: new FakeWorker() });
  expect((await open())()).toBe("yes");
});

it("si a la copia guardada se le perdió algo, lo dice hasta que lo recupera", async () => {
  const worker = new FakeWorker();
  register.mockResolvedValue({ active: worker });
  const offline = await open();
  expect(offline()).toBe("yes");
  worker.asked[0]?.postMessage(false);
  await vi.waitFor(() => expect(offline()).toBe("no"));

  page.dispatchEvent(new Event("online"));
  await settle();
  expect(worker.asked).toHaveLength(2);
  expect(offline()).toBe("no");
  worker.asked[1]?.postMessage(true);
  await vi.waitFor(() => expect(offline()).toBe("yes"));
});

it("si el navegador no deja guardar, no promete nada", async () => {
  register.mockRejectedValue(new TypeError("no se puede"));
  expect((await open())()).toBe("no");
});
