import { button, expect, load, playing, test } from "./help";

/** Hace como que el equipo no llega: el reloj del sonido se atrasa, igual que cuando se corta. */
const LATE = () => {
  const { prototype } = BaseAudioContext;
  const real = Object.getOwnPropertyDescriptor(prototype, "currentTime")?.get as () => number;
  Object.assign(globalThis, { late: 0 });
  Object.defineProperty(prototype, "currentTime", {
    get() {
      return real.call(this) - (globalThis as unknown as { late: number }).late;
    },
  });
};

test("si el sonido se corta, lo cuenta al parar y prepara más", async ({ page }) => {
  test.setTimeout(150_000);
  await page.addInitScript(LATE);
  await page.goto("/#pianista");
  await load(page);
  await button(page, "Empezar").click();
  await expect(playing(page)).toBeVisible();
  for (let cut = 0; cut < 3; cut++) {
    await page.waitForTimeout(2600);
    await page.evaluate(() => {
      (globalThis as unknown as { late: number }).late += 0.05;
    });
  }
  await page.waitForTimeout(5500);
  // Mientras se toca, nadie tiene que enterarse.
  const alert = page.getByText("hubo cortes en el sonido");
  await expect(alert).toHaveCount(0);
  await button(page, "Pausa").click();
  await expect(alert).toBeAttached();

  await page.getByRole("heading", { level: 1 }).getByRole("button").click();
  await expect(page.getByRole("heading", { name: "El sonido se cortó 3 veces" })).toBeVisible();
  const reserve = () => page.evaluate(() => localStorage.getItem("audio: más reserva"));
  expect(await reserve()).toBe("true");
  await button(page, "Hacerlo ahora").click();
  await expect(button(page, "Empezar")).toBeVisible({ timeout: 30_000 });
  await expect(alert).toHaveCount(0);
  await page.waitForTimeout(700);
  await button(page, "Empezar").click();
  await page.waitForTimeout(4000);
  await button(page, "Pausa").click();
  await expect(alert).toHaveCount(0);
});
