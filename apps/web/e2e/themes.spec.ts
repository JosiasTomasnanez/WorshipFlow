/** Separar las canciones por tema: se le ponen al revisarla, y después sirven para encontrarla. */
import { button, expect, own, test } from "./help";

test("las canciones se separan por tema, y al armar un repertorio también", async ({ page }) => {
  test.setTimeout(60_000);
  await own(page, "Firme");
  await own(page, "Alabaré");
  const themes = page.getByRole("group", { name: "Tema" });
  const song = (name: RegExp) => page.getByRole("link", { name });
  await expect(themes).toBeHidden();

  await page.getByRole("link", { name: "Ajustar Firme" }).click();
  await button(page, "Ponerle un tema").click();
  await button(page, "Navidad").click();
  await page.getByRole("textbox", { name: "Otro" }).fill("Jóvenes");
  await button(page, "Agregar el tema").click();
  await expect(button(page, "Jóvenes")).toHaveAttribute("aria-pressed", "true");
  await button(page, "Listo").click();
  await expect(button(page, "Navidad · Jóvenes")).toBeVisible();

  // Queda guardado, y en el inicio aparecen solo los que se usan.
  await page.reload();
  await expect(button(page, "Navidad · Jóvenes")).toBeVisible();
  await page.getByRole("link", { name: "Inicio" }).click();
  await expect(themes.getByRole("button")).toHaveText(["Todas", "Jóvenes", "Navidad"]);
  await themes.getByRole("button", { name: "Navidad" }).click();
  await expect(song(/^Firme/)).toBeVisible();
  await expect(song(/^Alabaré/)).toBeHidden();
  await themes.getByRole("button", { name: "Todas" }).click();
  await expect(song(/^Alabaré/)).toBeVisible();

  await page
    .getByRole("link", { name: /repertorio/i })
    .first()
    .click();
  await button(page, "Agregar canciones").click();
  const sheet = page.getByRole("dialog");
  await sheet.getByRole("button", { name: "Jóvenes" }).click();
  await expect(sheet.getByRole("listitem")).toHaveCount(1);
  await expect(sheet.getByRole("listitem")).toContainText("Firme");
});
