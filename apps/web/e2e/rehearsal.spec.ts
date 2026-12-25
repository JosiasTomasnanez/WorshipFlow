/** Ensayar en casa: sin lo que toca uno, más lento, y sin mover la mezcla con la que se toca. */
import type { Page } from "@playwright/test";
import { button, DOUBLE_TAP, expect, own, playing, test } from "./help";
import { listen, loudest } from "./listen";

/** Lo que toca cada uno en la canción inventada, según el acorde de cada compás. */
const NOTES = {
  "bajo D": 146.83,
  "bajo A": 110,
  "bajo Bm": 123.47,
  "bajo G": 98,
  "piano D": 369.99,
  "piano A": 277.18,
  "piano G": 246.94,
};
/** Quién suena más. */
const who = async (page: Page) => (await loudest(page, NOTES))?.split(" ")[0];

test("se ensaya sin lo que uno toca y más lento, y el domingo suena como siempre", async ({
  page,
}) => {
  test.setTimeout(240_000);
  await listen(page);
  await own(page, "Firme");
  await page.getByRole("link", { name: /^Firme/ }).click();
  await button(page, "Ensayar").click();
  const mine = page.getByRole("group", { name: "Cómo se oye lo que tocás" });
  await expect(mine.getByRole("button", { name: "No", exact: true })).toBeDisabled();
  await button(page, "Bajo").click();
  await expect(mine.getByRole("button", { name: "No", exact: true })).toBeEnabled();
  await button(page, "Cargar la canción").click();
  await expect(button(page, /^Empezar/)).toBeVisible({ timeout: 60_000 });
  await page.waitForTimeout(DOUBLE_TAP);

  // En la parte que más cuesta, y más lento: al abrirse de nuevo sigue en la misma.
  await page.getByRole("button", { name: /^Parte 2/ }).click();
  await expect(playing(page)).toHaveText("Parte 2");
  await expect(page.getByText("a 120, como va")).toBeVisible();
  await button(page, "80\u00a0%").click();
  await expect(page.getByText("a 96 en vez de 120")).toBeVisible();
  await expect(button(page, /^Empezar desde Parte 2/)).toBeVisible({ timeout: 90_000 });
  await page.waitForTimeout(DOUBLE_TAP);
  await button(page, /^Empezar/).click();
  // Sonando no se puede: cortaría la música.
  await expect(button(page, "90\u00a0%")).toBeDisabled();
  await expect.poll(() => who(page), { timeout: 15_000 }).toBe("piano");
  await mine.getByRole("button", { name: "Solo", exact: true }).click();
  await expect.poll(() => who(page), { timeout: 15_000 }).toBe("bajo");
  await button(page, "Pausa").click();

  // La próxima vez se acuerda de qué toca y de que la venía ensayando más lento.
  await page.waitForTimeout(DOUBLE_TAP);
  await page.reload();
  await expect(page.getByText("a 96 en vez de 120")).toBeVisible();
  await expect(button(page, "Bajo")).toHaveAttribute("aria-pressed", "true");

  // Tocándola de verdad no cambió nada.
  await page.goto("/#inicio");
  await page.getByRole("link", { name: /^Firme/ }).click();
  await expect(page.getByText("120 bpm")).toBeVisible();
  await button(page, "Mezcla").click();
  await expect(button(page, "Silenciar Bajo")).toHaveAttribute("aria-pressed", "false");
  await expect(button(page, "Bajo solo")).toHaveAttribute("aria-pressed", "false");
});
