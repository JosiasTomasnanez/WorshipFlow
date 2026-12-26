/** Lo que cambia solo en una parte: se elige al armar la canción, y se escucha tocando. */
import type { Page } from "@playwright/test";
import { button, DOUBLE_TAP, expect, load, own, playing, test } from "./help";
import { listen, loudest } from "./listen";

/** Lo que toca cada uno en el primer acorde de una parte. */
const BASS = { bajo: 146.83 };
const PIANO = { piano: 440 };

const parts = (page: Page) => page.getByRole("group", { name: "Así va a ir" }).getByRole("button");
const choice = (page: Page, track: string, level: string) =>
  page.getByRole("group", { name: track, exact: true }).getByRole("button", { name: level });

/** Entra por la tercera parte, y espera al quinto compás: tiene el mismo acorde que el primero. */
async function third(page: Page) {
  await button(page, "Parte 3").click();
  await button(page, "Empezar").click();
  await expect(playing(page)).toContainText("Parte 3");
  await expect(page.getByText("Compás 5 de 8")).toBeVisible({ timeout: 20_000 });
}

test("un instrumento se calla solo en una parte, y se puede apagar en el momento", async ({
  page,
}) => {
  await listen(page);
  await own(page, "Firme");
  await page.getByRole("link", { name: "Ajustar Firme" }).click();
  await page.getByRole("link", { name: "Tocar", exact: true }).click();
  await load(page);
  await button(page, "Orden").click();
  await button(page, "Sonido").click();
  await parts(page).nth(2).click();
  await expect(playing(page)).toContainText("Parte 3");
  await expect(choice(page, "Bajo", "Igual")).toHaveAttribute("aria-pressed", "true");
  await choice(page, "Bajo", "Nada").click();
  await expect(page.getByText("sin Bajo", { exact: true })).toBeVisible();

  // Se escucha desde un poco antes: el bajo está, y al llegar a la parte se va.
  await button(page, "Escuchar").click();
  await expect.poll(() => loudest(page, { ...BASS, sol: 98 }), { timeout: 20_000 }).toBeDefined();
  await expect.poll(() => loudest(page, PIANO), { timeout: 20_000 }).toBe("piano");
  await expect.poll(() => loudest(page, { ...BASS, la: 110, si: 123.47, sol: 98 })).toBeUndefined();
  // Si se cambia algo mientras suena, se vuelve a oír con eso.
  await choice(page, "Batería", "Nada").click();
  await expect(page.getByText("sin Batería, Bajo", { exact: true })).toBeVisible();
  await expect.poll(() => loudest(page, { ...BASS, sol: 98 }), { timeout: 20_000 }).toBeDefined();
  await button(page, "Deshacer").click();
  await expect(page.getByText("sin Bajo", { exact: true })).toBeVisible();
  await button(page, "Listo").click();
  await expect(button(page, "Empezar")).toBeVisible({ timeout: 30_000 });
  await page.waitForTimeout(DOUBLE_TAP);

  // Otro día sigue así.
  await page.reload();
  await load(page);
  await third(page);
  expect(await loudest(page, BASS)).toBeUndefined();
  await button(page, "Firme").click();
  const changes = page.getByRole("switch", { name: /^Cambios por parte/ });
  await expect(changes).toBeChecked();
  await expect(changes).toContainText("En Parte 3: sin Bajo");
  await changes.click();
  await expect.poll(() => loudest(page, { ...BASS, la: 110, si: 123.47, sol: 98 })).toBeDefined();
});
