/** Cada uno lee la canción como le sirve: la letra, los acordes, o los dos. */
import { lead } from "./band";
import { button, expect, load, test, unfold } from "./help";

test("cada uno elige qué lee, y los demás siguen viendo lo suyo", async ({ page, browser }) => {
  test.setTimeout(120_000);
  const band = await lead(page, browser);
  await page.goto("/#banda");
  await page.getByRole("switch", { name: "Compartir por el wifi" }).click();
  const code = (await page.getByText(/^\d{4}$/).textContent()) as string;
  await page.goto("/#pianista");
  await load(page);
  await button(page, /^Verso 1/).click();
  const sheet = page.locator("section", { has: page.getByRole("heading", { level: 2 }) });
  await expect(sheet.getByText("pecado,", { exact: true })).toBeVisible();

  const singer = await band.follow({ code });
  await button(singer, "Entrar").click();
  const theirs = singer.locator("section", { has: singer.getByRole("heading", { level: 2 }) });
  await expect(theirs.getByText("D7", { exact: true })).toBeVisible();
  await unfold(button(singer, "Mi pantalla"));
  await button(singer, "Solo letra").click();
  await button(singer, "Cerrar").click();
  await expect(theirs.getByText("pecado,", { exact: true })).toBeVisible();
  await expect(theirs.getByText("D7", { exact: true })).toHaveCount(0);

  // Y se anota algo, que vale para todos los que se llaman así.
  await unfold(button(singer, "Mi pantalla"));
  await button(singer, "Escribir mis notas").click();
  const note = singer.getByRole("textbox", { name: "Tu nota en Verso 1" });
  await note.fill("entro con segunda voz");
  await note.press("Enter");
  await button(singer, "Cerrar").click();
  await expect(theirs.getByText("entro con segunda voz")).toBeVisible();
  await expect(page.getByText("entro con segunda voz")).toHaveCount(0);

  // El que dirige no se enteró. Elige los acordes solos, y en números.
  await expect(sheet.getByText("D7", { exact: true })).toBeVisible();
  await unfold(button(page, /^En la cruz/));
  await button(page, "Solo acordes").click();
  await button(page, "Con números: 1 4 5").click();
  await expect(page.getByText("En esta canción el 1 es D.")).toBeVisible();
  await button(page, "Cerrar").click();
  await expect(sheet.getByText("1⁷", { exact: true })).toBeVisible();
  await expect(sheet.getByText("pecado,", { exact: true })).toHaveCount(0);
  await expect(theirs.getByText("pecado,", { exact: true })).toBeVisible();
  await band.stop();
});

test("lo que eligió queda en ese equipo para otro día, y se puede volver", async ({ page }) => {
  await page.goto("/#pianista");
  await load(page);
  await unfold(button(page, /^En la cruz/));
  await button(page, "Con números: 1 4 5").click();
  await button(page, "Cerrar").click();
  await page.reload();
  await load(page);
  await button(page, /^Verso 1/).click();
  const sheet = page.locator("section", { has: page.getByRole("heading", { level: 2 }) });
  await expect(sheet.getByText("5", { exact: true }).first()).toBeVisible();
  await unfold(button(page, /^En la cruz/));
  await expect(button(page, "Con números: 1 4 5")).toHaveAttribute("aria-pressed", "true");
  // Al volver de los acordes solos, que van más grandes, la letra tiene que entrar de nuevo.
  await button(page, "Solo acordes").click();
  await button(page, "Los dos").click();
  await button(page, "Do Re Mi").click();
  await button(page, "Cerrar").click();
  await expect(sheet.getByText("Re7", { exact: true })).toBeVisible();
  const lines = sheet.locator("[data-columns]").first();
  expect(await lines.evaluate((box) => box.scrollHeight - box.clientHeight)).toBeLessThanOrEqual(0);
});
