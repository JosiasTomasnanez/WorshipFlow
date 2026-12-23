import { afterEach, expect, it, vi } from "vitest";
import { DownloadError, download, within } from "./download";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const text = (response: Response) => response.text();

it("trae lo que hay", async () => {
  vi.stubGlobal("fetch", async () => new Response("motor"));
  expect(await download("/motor.wasm", text)).toBe("motor");
});

it.each([
  ["no hay internet", () => Promise.reject(new TypeError("Failed to fetch"))],
  ["no contesta", () => Promise.reject(new DOMException("tardó", "TimeoutError"))],
  ["el archivo ya no está", async () => new Response("", { status: 404 })],
])("se sabe que fue la descarga si %s", async (_, answer) => {
  vi.stubGlobal("fetch", answer);
  await expect(download("/motor.wasm", text)).rejects.toThrow(DownloadError);
});

it("lo que llega bien y no se puede usar no es culpa de internet", async () => {
  vi.stubGlobal("fetch", async () => new Response("motor"));
  const broken = download("/motor.wasm", () => Promise.reject(new RangeError("sin memoria")));
  await expect(broken).rejects.toThrow(RangeError);
});

it("no espera para siempre", async () => {
  vi.useFakeTimers();
  const waiting = within(new Promise(() => {}), 1000);
  const outcome = expect(waiting).rejects.toThrow(DownloadError);
  await vi.advanceTimersByTimeAsync(1000);
  await outcome;
  expect(await within(Promise.resolve("listo"), 1000)).toBe("listo");
  expect(vi.getTimerCount()).toBe(0);
});
