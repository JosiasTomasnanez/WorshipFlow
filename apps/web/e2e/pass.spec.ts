import type { Page } from "@playwright/test";
import { type Band, lead, type Second, secondApp } from "./band";
import { button, card, DOUBLE_TAP, expect, own, rows, saved, test } from "./help";
import { spilled } from "./looks";

let band: Band;
let desk: Second;
test.beforeEach(async ({ page, browser, baseURL }) => {
  band = await lead(page, browser);
  desk = await secondApp(browser, baseURL);
});
test.afterEach(async () => {
  await band.stop();
  desk.stop();
});

const title = (page: Page) => page.getByRole("heading", { level: 1 });
const sizes = async (page: Page) =>
  Object.entries(await saved(page))
    .filter(([name]) => name.startsWith("cancion-"))
    .map(([, size]) => size)
    .sort();

/** Abre la pantalla para darlas, y dice por dónde se entra. */
async function give(page: Page) {
  await page.goto("/#cargar");
  await page.getByRole("link", { name: "De otro equipo por el wifi" }).click();
  await button(page, "Dar las de este equipo").click();
  const door = page.getByRole("region", { name: "Cómo entra el otro equipo" });
  const address = await door.getByText(/^\d+(\.\d+){3}:\d+$/).textContent();
  const code = await door.getByText(/^\d{4}$/).textContent();
  return { address: address as string, code: code as string };
}

async function look(page: Page, { address, code }: Awaited<ReturnType<typeof give>>) {
  await page.getByRole("textbox", { name: /^La dirección/ }).fill(address);
  await page.getByRole("textbox", { name: "Su código" }).fill(code);
  await button(page, "Ver qué tiene el otro").click();
}

test("las canciones y el repertorio pasan por el wifi, con un código", async ({ page }) => {
  test.setTimeout(Number(process.env.LIMITE ?? 150_000));
  await own(page, "Firme");
  await own(page, "Santo");
  await page.goto("/#inicio");
  await page.getByRole("link", { name: /^Armar un repertorio/ }).click();
  await button(page, "Agregar canciones").click();
  for (const name of [/^Santo/, /^Firme/]) await button(page, name).click();
  await button(page, "Agregar 2 canciones").click();
  await page.getByRole("textbox", { name: "Nombre del repertorio" }).fill("Santa Cena");
  const listed = await rows(page).allInnerTexts();

  const other = await desk.open();
  await other.goto("/#pasar");
  const door = await give(page);
  // Con otro código no se ve nada.
  await look(other, { ...door, code: door.code === "1234" ? "4321" : "1234" });
  await expect(other.getByRole("alert")).toContainText("Ese código no es", { timeout: 10_000 });
  await look(other, door);
  await expect(other.getByText("Allá hay 2 canciones, y acá no está ninguna.")).toBeVisible();
  await expect(page.getByText("Se conectó un equipo, y está eligiendo")).toBeVisible();
  await button(other, /^Traer 2 canciones y un repertorio, \d+ MB$/).click();
  await expect(rows(other)).toHaveCount(2, { timeout: 60_000 });
  expect(await rows(other).allInnerTexts()).toEqual(listed);
  expect(await sizes(other)).toEqual(await sizes(page));
  await expect(page.getByText("Llegó todo lo que pidió")).toBeVisible();
  await expect(page.getByText("Ya tiene Firme y Santo.")).toBeVisible();

  // Otra vez: no hay nada para traer.
  await other.goto("/#pasar");
  await look(other, door);
  await expect(other.getByText("Los dos equipos tienen lo mismo.")).toBeVisible();

  // Cambian una allá, y acá se propone sin pisar nada solo.
  await page.goto("/#inicio");
  await page.getByRole("link", { name: "Ajustar Firme" }).click();
  await page.getByRole("textbox", { name: "Nombre de la canción" }).fill("Firme, en vivo");
  await expect(card(page, "Partes")).toBeVisible();
  await page.waitForTimeout(DOUBLE_TAP);
  // Mientras no tengan abierta la pantalla, no se dan.
  await other.goto("/#inicio");
  await other.goto("/#pasar");
  await look(other, door);
  await expect(other.getByRole("alert")).toContainText("No se llega al otro equipo", {
    timeout: 15_000,
  });
  await give(page);
  await button(other, "Probar de nuevo").click();
  await expect(other.getByText(/acá no falta ninguna/)).toBeVisible();
  const row = other.getByRole("checkbox", { name: /^Firme, en vivo/ });
  await expect(row).not.toBeChecked();
  await expect(button(other, "Elegí qué traer")).toBeDisabled();
  await other.setViewportSize({ width: 360, height: 640 });
  expect(await spilled(other)).toEqual([]);
  await other.waitForTimeout(DOUBLE_TAP);
  await button(other, "Marcar todo, y dejar igual que el otro").click();
  await expect(row).toBeChecked();
  await button(other, /^Traer una canción, \d+ MB$/).click();
  await expect(other.getByRole("textbox", { name: "Nombre de la canción" })).toHaveValue(
    "Firme, en vivo",
    { timeout: 60_000 },
  );
  await other.context().close();
});

test("si se corta el wifi mientras pasa una, sigue sola desde donde iba", async ({ page }) => {
  test.setTimeout(Number(process.env.LIMITE ?? 150_000));
  await own(page, "Firme");
  const other = await desk.open();
  // Se corta en la mitad de la primera, una sola vez.
  await other.addInitScript(() => {
    const Real = WebSocket;
    let pieces = 0;
    Object.assign(globalThis, {
      WebSocket: class extends Real {
        constructor(address: string) {
          super(address);
          this.addEventListener("message", ({ data }) => {
            if (String(data).startsWith("p ") && ++pieces === 2) this.close();
          });
          document.title = `entró ${Number(/\d+$/.exec(document.title)?.[0] ?? 0) + 1}`;
        }
      },
    });
  });
  await other.goto("/#pasar");
  await look(other, await give(page));
  await button(other, /^Traer una canción/).click();
  await expect(title(other)).toHaveText("Firme", { timeout: 20_000 });
  await expect(other.getByRole("textbox", { name: "Nombre de la canción" })).toHaveValue("Firme", {
    timeout: 60_000,
  });
  await expect(other).toHaveTitle(/ 2$/);
  expect(await sizes(other)).toEqual(await sizes(page));
  await other.context().close();
});
