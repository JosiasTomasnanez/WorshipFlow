/** Que la app entienda qué parte nombra la voz guía de una canción. */
import { readFile } from "node:fs/promises";
import type { Page } from "@playwright/test";
import { button, choose, expect, test } from "./help";
import { NAMES, RATE, type Words } from "./multitrack";

/** Las palabras las dice la voz de la app. No es la que se escucha en las canciones, pero habla. */
async function speech(page: Page): Promise<Words> {
  const file = await readFile(new URL("../src/audio/wasm/voice.pack", import.meta.url));
  // Adelante va la lista de palabras, y atrás el sonido de todas.
  const start = 8 + file.readUInt32LE(4);
  const voice = JSON.parse(file.toString("utf8", 8, start));
  const wanted = [...NAMES.map((name) => name.toLowerCase()), "3", "4"];
  const places = wanted.map((word) => [word, voice.words[word]] as [string, [number, number]]);
  const said = await page.evaluate(
    async ({ packed, places, rate, from }) => {
      const bytes = Uint8Array.from(atob(packed), (letter) => letter.charCodeAt(0));
      const all = await new OfflineAudioContext(1, 1, rate).decodeAudioData(bytes.buffer);
      const samples = all.getChannelData(0);
      const scale = rate / from;
      return places.map(([word, [at, length]]) => [
        word,
        Array.from(samples.slice(Math.round(at * scale), Math.round((at + length) * scale))),
      ]) as [string, number[]][];
    },
    { packed: file.toString("base64", start), places, rate: RATE, from: voice.rate },
  );
  return Object.fromEntries(said.map(([word, samples]) => [word, Float32Array.from(samples)]));
}

const card = (page: Page) =>
  page.locator("section").filter({ has: page.getByRole("heading", { name: "Partes" }) });
const names = async (page: Page) =>
  (await card(page).locator("li button[aria-haspopup] > :first-child").allTextContents()).join();

test("la app les pone a las partes el nombre que dice la voz guía", async ({ page }) => {
  await page.goto("/#cargar");
  const words = await speech(page);
  await choose(page, "Firme", { words });
  expect(await names(page)).toBe(NAMES.join());
  await expect(card(page).getByText(/falta el nombre/)).toHaveCount(0);
  await expect(button(page, "Que las nombre la app")).toHaveCount(0);

  // Lo que entendió es una propuesta: se cambia como siempre.
  await card(page)
    .getByRole("button", { name: /^Final/ })
    .click();
  await button(page, "Interludio").click();
  await expect.poll(() => names(page)).toBe([...NAMES.slice(0, -1), "Interludio"].join());
});

test.describe("sin internet la primera vez", () => {
  test.use({ serviceWorkers: "block" });

  test("se carga igual, y después se los pone", async ({ page }) => {
    page.removeAllListeners("console");
    const file = "**/words-*.bin";
    /** Al principio no contesta nadie, y después se corta. */
    let cut = () => {};
    const waiting = new Promise<void>((resolve) => {
      cut = resolve;
    });
    await page.route(file, async (route) => {
      await waiting;
      await route.abort();
    });
    await page.goto("/#cargar");
    const loaded = choose(page, "Firme", { words: await speech(page) });
    await expect(page.getByText("Escuchando cómo llama la voz guía a cada parte")).toBeVisible({
      timeout: 30_000,
    });
    cut();
    await loaded;
    expect(await names(page)).toBe("Parte A,Parte B,Parte C,Parte D");
    await expect(card(page).getByText("A 4 partes les falta el nombre.")).toBeVisible();

    const ask = button(page, "Que las nombre la app");
    await ask.click();
    await expect(card(page).getByText(/^No se pudo\./)).toBeVisible({ timeout: 30_000 });
    await page.unroute(file);
    // Una que ya nombraron no se toca.
    await card(page)
      .getByRole("button", { name: /^Parte D/ })
      .click();
    await button(page, "Interludio").click();
    await ask.click();
    await expect(card(page).getByText("Entendió 3. Fijate que estén bien.")).toBeVisible({
      timeout: 60_000,
    });
    expect(await names(page)).toBe([...NAMES.slice(0, -1), "Interludio"].join());
    await page.reload();
    await expect.poll(() => names(page)).toBe([...NAMES.slice(0, -1), "Interludio"].join());
  });
});
