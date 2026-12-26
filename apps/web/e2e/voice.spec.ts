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
