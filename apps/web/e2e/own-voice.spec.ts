/** La voz guía con la voz del equipo. Lo que "se dice" son notas, para saber después cuál se oyó. */
import { mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import type { Page } from "@playwright/test";
import settings from "../../../playwright.config";
import { wave } from "../src/voice/own";
import { button, DOUBLE_TAP, expect, load, own, playing, test } from "./help";
import { heard, listen, loudest } from "./listen";

const RATE = 48_000;
/** En el orden en que las va a pedir. Ninguna es una nota de la canción ni de su click. */
const SAID = {
  ...{ uno: 610, dos: 680, tres: 760, cuatro: 850 },
  ...{ parte1: 950, parte2: 1060, parte3: 1180, parte4: 1320 },
};

/** Cada una dura menos de medio segundo, con un silencio después. El ruido es el de cualquier lugar. */
function speak(notes: readonly number[]): Buffer {
  const seconds = (length: number) => Math.round(length * RATE);
  const each = seconds(1.5);
  const start = seconds(1.6);
  const samples = new Int16Array(start + notes.length * each);
  for (let at = 0; at < samples.length; at++) samples[at] = (((at * 7919) % 101) - 50) / 2;
  for (const [index, hertz] of notes.entries()) {
    const length = seconds(0.4);
    for (let n = 0; n < length; n++) {
      const fade = Math.min(1, n / seconds(0.01), (length - n) / seconds(0.02));
      const at = start + index * each + n;
      samples[at] =
        (samples[at] as number) + 9000 * fade * Math.sin((2 * Math.PI * hertz * n) / RATE);
    }
  }
  return Buffer.from(wave(samples, RATE));
}

const folder = path.join(tmpdir(), `voz-${process.pid}`);
mkdirSync(folder, { recursive: true });
const file = path.join(folder, "dicho.wav");
writeFileSync(file, speak(Object.values(SAID)));

const usual = settings.use?.launchOptions;
test.use({
  launchOptions: {
    ...usual,
    args: [
      ...(usual?.args ?? []),
      // Sin esto, el navegador de las pruebas no tiene a quién preguntarle si le dan permiso.
      "--use-fake-ui-for-media-stream",
      "--use-fake-device-for-media-stream",
      `--use-file-for-fake-audio-capture=${file}%noloop`,
    ],
  },
});

const count = (page: Page) => page.getByRole("heading", { name: /grabadas/ });

test("graban la voz guía de corrido, y así anuncia las partes", async ({ page, browser }) => {
  test.setTimeout(150_000);
  await listen(page);
  await own(page, "Firme");
  await page.getByRole("link", { name: "Voz guía" }).click();
  await expect(page.getByRole("heading", { name: "Son 8 palabras" })).toBeVisible();
  await button(page, "Empezar a grabar").click();
  // No hay que tocar nada más: va pidiendo una atrás de la otra.
  const asked = page.getByRole("region", { name: "Grabando" }).getByRole("heading");
  await expect(asked).toHaveText("Uno");
  await expect(asked).toHaveText("Cuatro", { timeout: 15_000 });
  await expect(asked).toHaveText("Parte 4", { timeout: 15_000 });
  await expect(count(page)).toHaveText("8 grabadas: están todas", { timeout: 15_000 });

  // Se la oye como tocando: el nombre y la cuenta, sin repetir el número que ya dijo.
  await button(page, "Escuchar Parte 3").click();
  const said = (word: keyof typeof SAID) =>
    expect.poll(() => loudest(page, SAID), { intervals: [60] }).toBe(word);
  await said("parte3");
  await said("dos");
  await said("cuatro");
  await expect(button(page, "Escuchar Parte 3")).toHaveAttribute("aria-pressed", "false");

  // En la canción anuncia la que viene, con esa voz.
  await page.goto("/#inicio");
  await page.getByRole("link", { name: /^Firme/ }).click();
  await load(page);
  await button(page, "Mezcla").click();
  await button(page, "Guía solo").click();
  await page.waitForTimeout(DOUBLE_TAP);
  await button(page, "Empezar").click();
  await expect(playing(page)).toContainText("Parte 1");
  await expect(page.getByText("Compás 4 de 4")).toBeVisible({ timeout: 20_000 });
  await said("parte2");
  await said("cuatro");
  expect(Math.max(...Object.values(await heard(page)))).toBeGreaterThan(0.1);
  await button(page, "Pausa").click();
  await page.waitForTimeout(DOUBLE_TAP);
  await button(page, "Volver al inicio").click();

  // Se lleva a otro equipo en un archivo.
  await page.goto("/#voz");
  await button(page, "Llevarla a otro equipo").click();
  const save = button(page, /^Guardar el archivo/);
  const [carried] = await Promise.all([page.waitForEvent("download"), save.click()]);
  expect(carried.suggestedFilename()).toBe("Voz guía (WorshipFlow).zip");
  const copy = path.join(folder, "voz.zip");
  await carried.saveAs(copy);
  await button(page, "Listo").click();
  const other = await (await browser.newContext()).newPage();
  await other.goto("/#cargar");
  await other.getByLabel("Elegir archivos").setInputFiles(copy);
  await expect(count(other)).toContainText("8 grabadas");
  await other.context().close();

  // Y se puede volver a la de la app.
  await button(page, "Volver a la voz de la app").click();
  await button(page, "Borrarlo").click();
  await expect(page.getByRole("heading", { name: "Son 8 palabras" })).toBeVisible();
  await page.reload();
  await expect(page.getByRole("heading", { name: "Son 8 palabras" })).toBeVisible();
});

test("sin permiso para el micrófono dice qué hacer", async ({ page }) => {
  await page.addInitScript(() => {
    const refused = () => Promise.reject(new DOMException("no", "NotAllowedError"));
    navigator.mediaDevices.getUserMedia = refused;
  });
  await page.goto("/#voz");
  await button(page, "Grabar Coro").click();
  await expect(page.getByRole("alert")).toContainText("no tiene permiso para usar el micrófono");
  await button(page, "Terminar").click();
  await expect(page.getByRole("heading", { name: "Voz guía" })).toBeVisible();
});
