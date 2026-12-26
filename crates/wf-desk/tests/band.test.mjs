/** El programa de la compu atiende a la banda igual que la app de Android. */
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { suite } from "../../../apps/android/test/suite.mjs";
import { startDesk, startProgram } from "./program.ts";

suite(startDesk);

describe("la app de esta compu", () => {
  let program;
  const folder = mkdtempSync(path.join(tmpdir(), "compu-"));
  beforeAll(async () => {
    mkdirSync(path.join(folder, "assets"));
    writeFileSync(path.join(folder, "index.html"), "la app");
    writeFileSync(path.join(folder, "assets/uno.js"), "uno");
    writeFileSync(
      path.join(folder, "_headers"),
      [
        "/*",
        "  Cross-Origin-Opener-Policy: same-origin",
        "  Content-Security-Policy: va en la página",
        "/",
        "  Cache-Control: public, max-age=0",
        "/assets/*",
        "  Cache-Control: immutable",
        "",
      ].join("\n"),
    );
    program = await startProgram(folder);
  }, 180_000);
  afterAll(() => program?.stop());

  const ask = (address, headers = {}) =>
    fetch(`http://127.0.0.1:${program.port}${address}`, { headers });

  it("va con las cabeceras de siempre, y no se guarda: al actualizar el programa cambia", async () => {
    const answer = await ask("/");
    expect([answer.status, await answer.text()]).toEqual([200, "la app"]);
    const sent = (name) => answer.headers.get(name);
    expect(sent("cross-origin-opener-policy")).toBe("same-origin");
    expect(sent("content-security-policy")).toBeNull();
    expect(sent("cache-control")).toBe("no-store");
    expect((await ask("/assets/uno.js")).headers.get("cache-control")).toBe("immutable");
    expect((await ask("/_headers")).status).toBe(404);
  });

  it("dice quién es, para que otra copia del programa no se abra dos veces", async () => {
    expect(await (await ask("/desk")).text()).toBe("WorshipFlow");
  });

  it("otra página no puede manejar la banda", async () => {
    const line = program.call({ origin: "http://ejemplo.com" });
    const closed = await new Promise((resolve) => {
      line.addEventListener("open", () => resolve("entró"));
      line.addEventListener("error", () => resolve("no entró"));
    });
    expect(closed).toBe("no entró");
  });

  it("si se abre en otra ventana, la de antes se entera y no vuelve a entrar", async () => {
    const [one, other] = [program.call(), program.call()];
    const code = await new Promise((resolve) => {
      for (const line of [one, other])
        line.addEventListener("close", (event) => resolve(event.code));
    });
    expect(code).toBe(4000);
    for (const line of [one, other]) line.close();
  });
});
