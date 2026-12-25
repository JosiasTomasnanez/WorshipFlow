/** Con una consola de muchos canales, cada cosa sale por el suyo. Sin ella, todo sigue como con el cable. */
import { button, DOUBLE_TAP, expect, load, own, test } from "./help";
import { heard, listen, sounding } from "./listen";

test("con la consola por USB cada instrumento sale por su canal, y el click no se cuela", async ({
  page,
}) => {
  test.setTimeout(150_000);
  await listen(page, 8);
  await own(page, "Firme");
  await page.goto("/#salidas");
  await button(page, "Ver cuántas tiene").click();
  await expect(page.getByRole("heading", { name: "8 salidas" })).toBeVisible();
  await button(page, "Cada cosa por su canal").click();

  // Se prueba uno por uno, mirando la consola.
  const from = (name: string) => page.getByLabel(`Por dónde sale ${name}`, { exact: true });
  for (const [name, by] of [
    ["Click", [1]],
    ["Coros", [7, 8]],
  ] as const) {
    await button(page, `Probar ${name}`).click();
    await expect.poll(() => sounding(page)).toEqual(by);
    await expect.poll(() => sounding(page), { timeout: 9000 }).toEqual([]);
  }
  await from("Bajo").selectOption("6");
  await from("Teclas").selectOption("1 y 2");
  await expect(page.getByRole("alert")).toContainText("Teclas: sale por un canal del click");
  await from("Teclas").selectOption("7 y 8");
  await expect(page.getByRole("alert")).toBeHidden();

  // La canción sale así, sin elegir nada más. En la primera parte hay solo bajo.
  await page.goto("/#inicio");
  await page.getByRole("link", { name: /^Firme/ }).click();
  await load(page);
  await button(page, "Mezcla").click();
  await button(page, "Silenciar Guía").click();
  await button(page, "Empezar").click();
  await expect(page.getByText("Compás 2 de 4")).toBeVisible({ timeout: 15_000 });
  await expect.poll(() => sounding(page)).toEqual([1, 6]);
  await button(page, "Silenciar Click").click();
  await expect.poll(() => sounding(page)).toEqual([6]);

  // Se puede cambiar sin parar la música.
  await button(page, "Bajo por el canal 5").click();
  await expect.poll(() => sounding(page)).toEqual([5, 6]);
  await button(page, /^Salidas/).click();
  await from("Bajo").selectOption("3");
  await expect.poll(() => sounding(page)).toEqual([3]);
  await button(page, "Cerrar").click();
});

test("si la consola no está enchufada lo dice, y suena todo por dos canales", async ({ page }) => {
  test.setTimeout(150_000);
  await listen(page);
  await own(page, "Firme");
  await page.evaluate(() => localStorage.setItem("salidas", "true"));
  await page.goto("/#antes");
  await expect(page.getByText("No se ve la consola", { exact: true })).toBeVisible();
  await page.goto("/#inicio");
  await page.getByRole("link", { name: /^Firme/ }).click();
  await expect(page.getByText(/^No se ve la consola: sale todo por dos canales/)).toBeVisible();
  await load(page);
  await button(page, "Empezar").click();
  await expect(page.getByText("Compás 2 de 4")).toBeVisible({ timeout: 15_000 });
  const { left, right } = await heard(page);
  expect(Math.min(left, right)).toBeGreaterThan(0.05);
  // Tocando no deja irse.
  await button(page, "Pausa").click();
  await page.waitForTimeout(DOUBLE_TAP);
  await button(page, "Volver al inicio").click();

  await page.goto("/#salidas");
  await button(page, "Usar siempre dos").click();
  await page.goto("/#antes");
  await expect(button(page, "Izquierda")).toBeVisible();
});
