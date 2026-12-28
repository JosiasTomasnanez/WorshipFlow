/** Las indicaciones para los que tocan: quién las ve, y cuándo. */
import { lead } from "./band";
import { button, DOUBLE_TAP, expect, load, test, unfold } from "./help";

test("la indicación de una parte la ven los que tocan antes de llegar, y la gente no", async ({
  page,
  browser,
}) => {
  test.setTimeout(150_000);
  const band = await lead(page, browser);
  await page.goto("/#pianista");
  await load(page);
  await button(page, "Orden").click();
  const parts = page.getByRole("group", { name: "Así va a ir" }).getByRole("button");
  const sheet = page.getByRole("dialog", { name: "Indicación" });
  // Con una de las de siempre alcanza un toque.
  await parts.nth(1).click();
  await unfold(button(page, "Agregar"));
  await sheet.getByRole("button", { name: "Suave" }).click();
  await expect(sheet).toHaveCount(0);
  await expect(button(page, "Suave")).toBeVisible();
  // Y una escrita por ellos.
  await parts.first().click();
  await unfold(button(page, "Agregar"));
  await sheet.getByRole("textbox", { name: "Otra" }).fill("segunda voz de Ana");
  await sheet.getByRole("button", { name: "Listo" }).click();
  await expect(sheet).toHaveCount(0);
  await page.waitForTimeout(DOUBLE_TAP);
  await button(page, "Listo").click();
  await expect(button(page, "Empezar")).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText("segunda voz de Ana")).toBeVisible();
  await expect(page.getByText(/^Sigue .*\. Indicación: Suave$/)).toBeAttached();

  await page.goto("/#banda");
  await page.getByRole("switch", { name: "Compartir por el wifi" }).click();
  const code = (await page.getByText(/^\d{4}$/).textContent()) as string;
  await page.goto("/#pianista");
  const musician = await band.follow({ code });
  await button(musician, "Entrar").click();
  await expect(musician.getByText("segunda voz de Ana")).toBeVisible();
  // Los coristas también tocan. La gente no tiene por qué enterarse.
  const singers = await band.follow({ code });
  await button(singers, "Letra para los coristas").click();
  const wall = await band.follow({ code });
  await button(wall, "Letra para la gente").click();
  await load(page);
  await page.waitForTimeout(DOUBLE_TAP);
  await button(page, "Empezar").click();
  await expect(musician.getByText("Indicación: Suave", { exact: false }).first()).toBeAttached();
  await expect(singers.getByText(/· Suave$/)).toBeAttached({ timeout: 40_000 });
  await expect(musician.locator("p", { hasText: /^Indicación:Suave$/ })).toBeVisible();
  await expect(wall.getByText(/Suave|Ana/)).toHaveCount(0);
  await band.stop();
});
