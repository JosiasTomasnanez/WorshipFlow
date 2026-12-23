import { afterEach, beforeEach, expect, it, vi } from "vitest";

/** El que guarda la app, visto desde la página. */
class FakeWorker extends EventTarget {
  state = "installing";

  become(state: string) {
    this.state = state;
    this.dispatchEvent(new Event("statechange"));
  }
}

let page: EventTarget;
let register: ReturnType<typeof vi.fn>;

beforeEach(() => {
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
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

const settle = () => new Promise((resolve) => setTimeout(resolve));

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

it("con una versión guardada anda aunque no haya internet para buscar otra", async () => {
  register.mockResolvedValue({ active: new FakeWorker(), installing: new FakeWorker() });
  expect((await open())()).toBe("yes");
});

it("si el navegador no deja guardar, no promete nada", async () => {
  register.mockRejectedValue(new TypeError("no se puede"));
  expect((await open())()).toBe("no");
});
