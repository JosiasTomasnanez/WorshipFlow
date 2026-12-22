import { expect, type Page, test } from "@playwright/test";
import { heard, listen } from "./listen";

const button = (page: Page, name: string | RegExp) =>
  page.getByRole("button", { name, exact: typeof name === "string" });

/** Cualquier error en la consola es una falla, aunque la pantalla se vea bien. */
test.beforeEach(({ page }) => {
  page.on("pageerror", (error) => {
    throw error;
  });
  page.on("console", (message) => {
    if (message.type() === "error") throw new Error(message.text());
  });
});

test("la prueba del equipo llega hasta el resultado sin cortes", async ({ page }) => {
  await listen(page);
  await page.goto("/#prueba");
  await button(page, "Empezar la prueba").click();
  await expect(page.getByText("Armando una canción de ejemplo")).toBeVisible();
  await expect(page.getByText("Tocando 16 pistas a la vez")).toBeVisible({ timeout: 60_000 });
  await expect(page.getByText("Salto 10 de 10")).toBeVisible({ timeout: 60_000 });
  const report = page.locator("pre");
  await page.getByText("Ver todas las mediciones").click({ timeout: 30_000 });
  await expect(report).toContainText("16 pistas: 12 s, 0 cortes");
  await expect(report).toContainText("Con 10 saltos");
  await expect(report).toContainText("Reinicios del motor: 0. Pistas con error: 0");

  // De oído: primero suena el click de un lado y después el piano del otro.
  const sides = async () => {
    await page.waitForTimeout(1500);
    const { left, right } = await heard(page);
    return [left > 0.02, right > 0.02];
  };
  await button(page, "Probar izquierda y derecha").click();
  expect(await sides()).toEqual([true, false]);
  await button(page, "Izquierda").click();
  expect(await sides()).toEqual([false, true]);
  await button(page, "Derecha").click();
  await expect(
    page.getByRole("heading", { name: "Izquierda y derecha salen separadas" }),
  ).toBeVisible();
});

test("el modo pianista funciona entero sin internet", async ({ page, context }) => {
  await listen(page);
  await page.goto("/");
  const bars = page.locator('meta[name="theme-color"]');
  const calm = (await bars.getAttribute("content")) as string;
  // Queda guardada apenas se abre por primera vez.
  await page.evaluate(() => navigator.serviceWorker.ready);
  await context.setOffline(true);
  await page.reload();
  expect(await page.evaluate(() => crossOriginIsolated)).toBe(true);

  await page.getByRole("link", { name: /Modo pianista/ }).click();
  await button(page, "Cargar la canción").click();
  await button(page, "Empezar").click({ timeout: 90_000 });
  const section = page.getByRole("heading", { level: 2 });
  await expect(page.getByText("Entra en 1")).toBeVisible();
  await expect(page.getByText("Compás 1 de 4")).toBeVisible();
  await expect.poll(async () => (await heard(page)).left).toBeGreaterThan(0.05);

  // Un toque espera a que termine la parte; el segundo salta en el próximo compás.
  await button(page, "Verso 2").click();
  await expect(button(page, /^Al terminar, salta a Verso 2/)).toBeVisible();
  await button(page, "Verso 2").click();
  await expect(section).toHaveText("Verso 2", { timeout: 6000 });
  await expect(page.getByText("Sobre una cruz")).toBeVisible();
  // Las barras del navegador también toman el color de la parte.
  await expect(bars).not.toHaveAttribute("content", calm);

  // Rescate: queda solo el pad, y se vuelve a entrar por donde haga falta.
  await button(page, "Solo pad").click();
  await expect(page.getByText("Suena solo el pad")).toBeVisible();
  await page.waitForTimeout(3000);
  expect((await heard(page)).left).toBeGreaterThan(0.005);
  await button(page, "Coro").first().click();
  await expect(page.getByText(/^Entra en/)).toBeVisible();
  await expect(page.getByText("Compás 1 de 8")).toBeVisible({ timeout: 6000 });

  await button(page, "Terminar").click();
  await expect(button(page, "Seguir tocando")).toBeVisible();
  await expect(button(page, "Empezar")).toBeVisible({ timeout: 15_000 });
});

test("manda el click a la izquierda y la banda a la derecha", async ({ page }) => {
  await listen(page);
  await page.goto("/#pianista");
  await button(page, "Cargar la canción").click();
  await expect(button(page, "Empezar")).toBeVisible({ timeout: 90_000 });
  await button(page, "Sonido").click();
  await button(page, "Click a la izquierda, banda a la derecha").click();
  await page.getByLabel("Click", { exact: true }).fill("0");
  await button(page, "Cerrar").click();
  await button(page, "Empezar").click();
  await expect(page.getByText("Compás 2 de 4")).toBeVisible({ timeout: 10_000 });

  // Con el click en cero, a la izquierda no tiene que quedar nada.
  const band = await heard(page);
  expect(band.right).toBeGreaterThan(0.05);
  expect(band.left).toBeLessThan(0.0001);

  await button(page, "Sonido").click();
  await page.getByLabel("Click", { exact: true }).fill("0.7");
  await expect.poll(async () => (await heard(page)).left).toBeGreaterThan(0.05);
});

test("si está abierta en otra pestaña avisa, y al cerrarla sigue", async ({ page, context }) => {
  await page.goto("/#pianista");
  await button(page, "Cargar la canción").click();
  await expect(button(page, "Empezar")).toBeVisible({ timeout: 90_000 });

  const second = await context.newPage();
  await second.goto("/#pianista");
  await button(second, "Cargar la canción").click();
  await expect(second.getByText("La app está abierta en otra pestaña")).toBeVisible();
  // La primera se cierra cuando la segunda ya está insistiendo.
  await button(second, "Probar de nuevo").click();
  await page.close();
  await expect(button(second, "Empezar")).toBeVisible();
});
