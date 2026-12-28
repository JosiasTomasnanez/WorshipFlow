/** Que una canción suene tan fuerte como las demás. */
import { button, expect, load, test, unfold } from "./help";
import { multitrack } from "./multitrack";

test("una canción nueva ya queda pareja con las demás, y se la puede mover entera", async ({
  page,
}) => {
  await page.goto("/#cargar");
  await page.getByLabel("Elegir archivos").setInputFiles(await multitrack());
  await expect(page.getByRole("textbox", { name: "Nombre de la canción" })).toHaveValue("Firme", {
    timeout: 60_000,
  });
  await page.getByRole("link", { name: "Tocar", exact: true }).click();
  await load(page);
  await unfold(button(page, /^Firme/));
  const volume = page.getByRole("group", { name: "Volumen de la canción entera" });
  const shown = volume.locator("output");
  await expect(page.getByText("Así suena pareja con las demás.")).toBeVisible();
  const even = Number(await shown.textContent());
  expect(even).not.toBe(100);

  await button(page, "Canción más baja").click();
  await expect(shown).toHaveText(`${even - 5}`);
  await expect(page.getByText("Así suena pareja con las demás.")).toBeHidden();
  await button(page, "Cerrar").click();
  // Lo acomodado queda para la próxima.
  await page.reload();
  await load(page);
  await unfold(button(page, /^Firme/));
  await expect(shown).toHaveText(`${even - 5}`);
  await button(page, "Emparejarla con las demás").click();
  await expect(shown).toHaveText(`${even}`);
});
