import type { Page } from "@playwright/test";
import { button, choose, DOUBLE_TAP, expect, load, playing, test } from "./help";
import { heard, listen, loudest } from "./listen";
import { GUIDE } from "./multitrack";

/** Más bajo que esto, no se oye. */
const SILENCE = 0.005;
const voice = (page: Page) => page.getByRole("switch", { name: "Anuncia la parte que viene" });

test("una voz anuncia la parte que viene de verdad, solo de su lado, y se puede apagar", async ({
  page,
}) => {
  await listen(page);
  await page.goto("/#pianista");
  await load(page);
  // Queda ella sola, del lado de los músicos.
  await button(page, "Mezcla").click();
  await button(page, "Click a la izquierda, banda a la derecha").click();
  await button(page, "Silenciar Click").click();
  await button(page, "Guía solo").click();
  await page.waitForTimeout(DOUBLE_TAP);
  await button(page, "Empezar").click();
  // Antes de entrar dice cómo se llama la primera y cuenta.
  await expect.poll(async () => (await heard(page)).left).toBeGreaterThan(0.1);
  await expect(page.getByText("Compás 3 de 4")).toBeVisible({ timeout: 15_000 });
  expect((await heard(page)).left).toBeLessThan(SILENCE);
  await expect(page.getByText("Compás 4 de 4")).toBeVisible();
  await expect.poll(async () => (await heard(page)).left, { timeout: 2500 }).toBeGreaterThan(0.1);
  expect((await heard(page)).right).toBeLessThan(SILENCE);

  // Si saltan, anuncia adónde van.
  await expect(playing(page)).toContainText("Verso 1");
  await expect(page.getByText("Compás 2 de 8")).toBeVisible();
  expect((await heard(page)).left).toBeLessThan(SILENCE);
  await button(page, "Interludio").click();
  await button(page, /^Saltar ya Interludio/).click();
  await expect.poll(async () => (await heard(page)).left, { timeout: 2800 }).toBeGreaterThan(0.1);
  await expect(playing(page)).toContainText("Interludio");

  // Apagada no dice nada, y queda así para la próxima.
  await button(page, "En la cruz").click();
  await voice(page).click();
  await expect(voice(page)).not.toBeChecked();
  await button(page, "Cerrar").click();
  await expect(page.getByText("Compás 4 de 4")).toBeVisible({ timeout: 15_000 });
  await page.waitForTimeout(1500);
  expect((await heard(page)).left).toBeLessThan(SILENCE);
  await page.waitForTimeout(3000);
  await page.reload();
  await button(page, "En la cruz").click();
  await expect(voice(page)).not.toBeChecked();
});

test("puede solo nombrar la parte, o no decir nada en una", async ({ page }) => {
  await listen(page);
  await page.goto("/#pianista");
  await load(page);
  // En la segunda parte, nada. Se elige al armar el orden.
  await button(page, "Orden").click();
  await button(page, "Sonido").click();
  await page.getByRole("group", { name: "Así va a ir" }).getByRole("button").nth(1).click();
  const guide = page.getByRole("group", { name: "Voz guía", exact: true });
  await guide.getByRole("button", { name: "Nada" }).click();
  await expect(page.getByText("sin voz guía", { exact: true })).toBeVisible();
  await button(page, "Listo").click();
  await expect(button(page, "Empezar")).toBeVisible({ timeout: 30_000 });
  await page.waitForTimeout(DOUBLE_TAP);

  await button(page, "En la cruz").click();
  await page.getByRole("switch", { name: "Cuenta hasta entrar" }).click();
  await button(page, "Cerrar").click();
  await button(page, "Mezcla").click();
  await button(page, "Click a la izquierda, banda a la derecha").click();
  await button(page, "Silenciar Click").click();
  await button(page, "Guía solo").click();
  await page.waitForTimeout(DOUBLE_TAP);
  await button(page, "Empezar").click();
  const said = async () => (await heard(page)).left;
  // Dice cómo se llama la primera, y no cuenta: en el resto del compás no se oye nada.
  await expect.poll(said).toBeGreaterThan(0.1);
  await page.waitForTimeout(1400);
  for (let look = 0; look < 5; look++) {
    expect(await said()).toBeLessThan(SILENCE);
    await page.waitForTimeout(150);
  }
  await expect(page.getByText("Compás 4 de 4")).toBeVisible({ timeout: 15_000 });
  for (let look = 0; look < 12; look++) {
    expect(await said()).toBeLessThan(SILENCE);
    await page.waitForTimeout(200);
  }
  await expect(playing(page)).toContainText("Verso 1", { timeout: 5000 });
});

test("al empezar por el medio, la banda sube de a poco mientras se cuenta", async ({ page }) => {
  await listen(page);
  await page.goto("/#pianista");
  await load(page);
  await button(page, "Mezcla").click();
  await button(page, "Click a la izquierda, banda a la derecha").click();
  await button(page, "En la cruz").click();
  const swell = page.getByRole("switch", { name: /^La banda entra de a poco/ });
  await swell.click();
  await expect(swell).toBeChecked();
  await button(page, "Cerrar").click();
  await page.waitForTimeout(DOUBLE_TAP);
  const map = page.getByRole("group", { name: "Partes de la canción" });
  await map.getByRole("button", { name: /^Coro/ }).first().click();
  await button(page, "Empezar").click();
  await expect(page.getByText(/^Entra en 1$/)).toBeVisible({ timeout: 6000 });
  const before = (await heard(page)).right;
  expect(before).toBeGreaterThan(0.005);
  await expect(playing(page)).toContainText("Coro");
  await expect
    .poll(async () => (await heard(page)).right, { timeout: 4000 })
    .toBeGreaterThan(before);

  // Queda así para la próxima, y la primera parte entra como siempre: antes no hay nada.
  await page.waitForTimeout(3000);
  await page.reload();
  await load(page);
  await button(page, "Mezcla").click();
  await button(page, "Empezar").click();
  await expect(page.getByText(/^Entra en 2$/)).toBeVisible({ timeout: 6000 });
  expect((await heard(page)).right).toBeLessThan(SILENCE);
});

test("si la canción trae su voz, se elige cuál anuncia", async ({ page }) => {
  await listen(page);
  await page.goto("/#cargar");
  await choose(page, "Firme", { guided: true });
  await page.goto("/#inicio");
  await page.getByRole("link", { name: /^Firme/ }).click();
  await load(page);
  /** Si en el último compás de la primera parte se oye la voz que trae la canción. */
  const recorded = async () => {
    await expect(page.getByText("Compás 4 de 4")).toBeVisible({ timeout: 20_000 });
    await page.waitForTimeout(1000);
    return (await loudest(page, { guide: GUIDE })) === "guide";
  };
  await button(page, "Mezcla").click();
  await button(page, "Silenciar Click").click();
  await button(page, "Guía solo").click();
  await page.waitForTimeout(DOUBLE_TAP);
  await button(page, "Empezar").click();
  expect(await recorded()).toBe(true);

  await button(page, "Firme").click();
  await expect(button(page, "La de la canción")).toHaveAttribute("aria-pressed", "true");
  await button(page, "La de la app").click();
  await expect(page.getByText(/anuncia la que viene de verdad/).first()).toBeVisible();
  await button(page, "Cerrar").click();
  await page.waitForTimeout(DOUBLE_TAP);
  // Tienen la misma perilla, así que sigue sola. Se vuelve a la primera parte para oír el mismo lugar.
  await button(page, "Intro").click();
  await button(page, /^Saltar ya Intro/).click();
  await expect(playing(page)).toContainText("Intro");
  expect(await recorded()).toBe(false);
  expect(Math.max(...Object.values(await heard(page)))).toBeGreaterThan(0.1);

  // Queda elegida para esta canción.
  await page.waitForTimeout(3000);
  await page.reload();
  await button(page, "Firme").click();
  await expect(button(page, "La de la app")).toHaveAttribute("aria-pressed", "true");
});
