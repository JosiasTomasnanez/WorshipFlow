/** El programa de la compu, con la página de verdad: muestra la app, y desde ahí se dirige a la banda. */
import { type Program, startProgram } from "../../../crates/wf-desk/tests/program.ts";
import { apart } from "./apart";
import { built, following } from "./band";
import { button, expect, load, playing, test } from "./help";

let program: Program;
let band: ReturnType<typeof following>;
test.beforeEach(async ({ browser }) => {
  // Compilarlo la primera vez lleva un rato.
  test.setTimeout(240_000);
  program = await startProgram(process.env.E2E_DESK ? undefined : built("desk"));
  band = following(browser, program.band);
});
test.afterEach(async () => {
  await band.close();
  program.stop();
});

test("desde una compu se dirige a la banda, también si se abre en otra ventana", async ({
  page,
}) => {
  await page.goto(`http://localhost:${program.port}/`);
  // Trae todo adentro: no hay nada que guardar para cuando no haya internet.
  await expect(page.getByText("Ya funciona sin internet")).toBeVisible();
  expect(await page.evaluate(() => [isSecureContext, crossOriginIsolated])).toEqual([true, true]);

  await page.getByRole("link", { name: /^Banda conectada/ }).click();
  await page.getByRole("switch", { name: "Compartir por el wifi" }).click();
  const code = (await page.getByText(/^\d{4}$/).textContent()) as string;
  const other = await band.follow({ code, name: "Dami" });
  await button(other, "Entrar").click();
  await expect(page.getByRole("switch", { name: /^Dami/ })).toBeVisible();

  await page.getByRole("link", { name: "Inicio" }).click();
  await page.getByRole("link", { name: /^Modo pianista/ }).click();
  await load(page);
  await button(page, "Empezar").click();
  await expect(other.getByText(/^Compás \d+ de \d+$/)).toBeAttached({ timeout: 15_000 });
  await expect(playing(other)).toHaveText(await playing(page).innerText());
  const gaps = (await apart(page, other, 9000)).map(({ seen }) => seen);
  console.log(`Diferencia entre las dos pantallas, en milisegundos: ${gaps.join(", ")}`);
  expect(gaps.length).toBeGreaterThan(1);
  expect(Math.max(...gaps.map(Math.abs))).toBeLessThan(100);

  // En otra ventana dirige la nueva, y los que miran pasan solos a esa.
  const next = await page.context().newPage();
  await next.goto(`http://localhost:${program.port}/#banda`);
  await expect(next.getByRole("switch", { name: /^Dami/ })).toBeVisible({ timeout: 15_000 });
  await expect(other.getByRole("heading", { name: "Ya estás adentro" })).toBeVisible();
  // En la primera sigue la música, y dice por qué ya no comparte.
  await button(page, /En la cruz/).click();
  await button(page, /^Banda/).click();
  await expect(page.getByRole("alert")).toContainText("abierto en otra ventana");
  await expect(button(page, "Pausa")).toBeAttached();
});
