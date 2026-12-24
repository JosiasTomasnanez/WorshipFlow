import { type Band, lead } from "./band";
import { button, DOUBLE_TAP, expect, load, playing, test } from "./help";

let band: Band;
test.beforeEach(async ({ page, browser }) => {
  band = await lead(page, browser);
});
test.afterEach(() => band.stop());

test("cada músico ve en su celu lo que suena, y el director lo maneja", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("link", { name: /^Banda conectada/ }).click();
  await page.getByRole("switch", { name: "Compartir por el wifi" }).click();
  await expect(page.getByRole("img", { name: "Código para escanear con la cámara" })).toBeVisible();
  const code = (await page.getByText(/^\d{4}$/).textContent()) as string;
  await expect(page.getByRole("heading", { name: "Todavía no entró nadie" })).toBeVisible();

  const other = await band.follow({ code, name: "Dami" });
  await button(other, "Entrar").click();
  await expect(other.getByRole("heading", { name: "Ya estás adentro" })).toBeVisible();
  await expect(page.getByRole("switch", { name: /^Dami/ })).toBeVisible();

  await page.getByRole("link", { name: "Inicio" }).click();
  await page.getByRole("link", { name: /^Modo pianista/ }).click();
  await expect(playing(other)).toHaveText("Intro");
  await load(page);
  await button(page, "Empezar").click();
  await expect(other.getByText(/^Compás \d+ de \d+$/)).toBeAttached({ timeout: 15_000 });
  await expect(playing(other)).toHaveText(await playing(page).innerText());

  // Quien mira no puede tocar nada.
  await expect(button(other, "Pausa")).toHaveCount(0);
  await expect(button(other, /^Coro/).first()).toBeDisabled();
  await expect(other.getByRole("status")).toHaveText(/^En vivo/);
  await button(other, "Mi pantalla").click();
  await button(other, "Pedir para manejar").click();
  await button(other, "Cerrar").click();

  // Se lo permiten desde la canción, sin dejar de tocar.
  await button(page, /En la cruz/).click();
  await button(page, /^Banda/).click();
  await page.getByRole("switch", { name: /^Dami/ }).click();
  await button(page, "Cerrar").click();
  await expect(button(other, "Pausa")).toBeVisible();
  await other.waitForTimeout(DOUBLE_TAP);
  await button(other, "Pausa").click();
  await expect(button(page, /^Seguir/)).toBeVisible();
  await expect(button(other, /^Seguir/)).toBeVisible();
});
