/** El servidor que lleva adentro la app de Android. */
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startDesk } from "./desk.ts";
import { suite } from "./suite.mjs";

suite(startDesk);

describe("buscar quién dirige", () => {
  let desk;
  let hear = () => {};
  beforeAll(async () => {
    const folder = mkdtempSync(path.join(tmpdir(), "banda-"));
    desk = await startDesk(folder, (line) => line.startsWith("found") && hear(line));
  }, 60_000);
  afterAll(() => desk?.stop());

  const find = (port) =>
    new Promise((resolve) => {
      const start = performance.now();
      hear = (line) => resolve({ line, took: performance.now() - start });
      desk.find(port, "127.0.0.1");
    });

  it("lo encuentra enseguida, y dice por dónde se entra", async () => {
    const { line, took } = await find(desk.port);
    expect(line).toBe(`found 127.0.0.1:${desk.port}`);
    expect(took).toBeLessThan(1200);
  });

  it("si no hay nadie, no se queda esperando", async () => {
    const { line, took } = await find(desk.port + 1);
    expect(line).toBe("found ");
    expect(took).toBeLessThan(2500);
  });
});
