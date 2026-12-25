/** Tocar una canción en otro tono y a otro tempo. Se escucha qué nota suena, y cuándo. */
import type { Page } from "@playwright/test";
import { button, card, DOUBLE_TAP, expect, load, own, saved, test } from "./help";
import { listen, loudest } from "./listen";

/** El bajo de la canción inventada: el primer compás va en Re y el cuarto en Sol. Al lado, un tono más abajo. */
const FIRST = { D: 146.83, C: 130.81, E: 164.81 };
const FOURTH = { G: 98, F: 87.31 };

/** Las versiones en otro tono o tempo que hay guardadas. */
const versions = async (page: Page) =>
  Object.keys(await saved(page).catch(() => ({}))).filter((name) => name.startsWith("version-"));

const tempo = (page: Page) => page.getByRole("textbox", { name: "Golpes por minuto" });
const link = (page: Page, name: string | RegExp) => page.getByRole("link", { name });

/** Toca desde el principio, hasta que el bajo dio la primera nota. */
async function first(page: Page) {
  await button(page, "Empezar").click();
  await expect(page.getByText("Compás 1 de 4")).toBeVisible({ timeout: 10_000 });
  await expect.poll(() => loudest(page, FIRST)).toBeDefined();
  return loudest(page, FIRST);
}

/** Para la música, y espera a que los botones acepten otro toque. */
async function pause(page: Page) {
  await button(page, "Pausa").click();
  await page.waitForTimeout(DOUBLE_TAP);
}

/** Espera a que la canción esté lista otra vez, con lo que se cambió. */
async function ready(page: Page) {
  await expect(button(page, "Empezar")).toBeVisible({ timeout: 20_000 });
  await page.waitForTimeout(DOUBLE_TAP);
}

test("la canción queda en el tono y al tempo que elijan, y así suena", async ({ page }) => {
  await listen(page);
  await own(page, "Firme");
  await link(page, "Ajustar Firme").click();
  const how = card(page, "Cómo la tocan");
  await expect(how).toContainText("D · 120");
  await how.getByRole("button", { name: "Cambiar" }).click();
  await button(page, "C").click();
  await tempo(page).fill("100");
  const sheet = page.getByRole("dialog", { name: "Tono y tempo" });
  await expect(sheet).toContainText("Un tono más abajo y más lenta que la grabación.");
  await button(page, "Listo").click();
  // Se prepara sola. La grabación sigue siendo la misma.
  await expect(how).toContainText("C · 100");
  await expect(how).toContainText("Ya está lista para tocar así.", { timeout: 30_000 });
  await expect(card(page, "Tono de la grabación")).toContainText("Dmayor");
  // La pista de click que traía está apagada, porque el click lo pone la app: esa no hace falta.
  expect(await versions(page)).toHaveLength(3);

  await link(page, "Tocar").click();
  await load(page);
  await expect(page.getByText("0:00/0:57")).toBeVisible();
  expect(await first(page)).toBe("C");
  // A 120, el final del cuarto compás ya sería el verso: suena donde dice la pantalla.
  await expect(page.getByText("Compás 4 de 4")).toBeVisible({ timeout: 10_000 });
  // La pantalla espera a lo que se oye, y acá se escucha un poco antes: hasta medio segundo, según el equipo.
  await page.waitForTimeout(1200);
  expect(await loudest(page, { ...FIRST, ...FOURTH })).toBe("F");

  // Se arrepienten: vuelve a como se grabó, y lo preparado no queda ocupando lugar.
  await pause(page);
  await button(page, "Firme").click();
  await button(page, "Cambiar el tono o el tempo").click();
  await button(page, "Como se grabó: D · 120").click();
  await button(page, "Listo").click();
  await expect(page.getByText("0:00/0:48")).toBeVisible();
  await ready(page);
  expect(await first(page)).toBe("D");
  await pause(page);
  await button(page, "Volver al inicio").click();
  await expect(link(page, /^Firme/)).toContainText("D120 · 0:48");
  await expect.poll(() => versions(page), { timeout: 10_000 }).toEqual([]);
});

test("en un repertorio va en otro tono, y fuera de ahí sigue en el de siempre", async ({
  page,
}) => {
  await listen(page);
  await own(page, "Firme");
  await link(page, /^Armar un repertorio/).click();
  await button(page, "Agregar canciones").click();
  await button(page, /^Firme/).click();
  await button(page, "Agregar 1 canción").click();
  const row = button(page, /^1 ?Firme/);
  await expect(row).toContainText("D120");
  await row.click();
  await button(page, "Tono y tempo").click();
  await button(page, "E").click();
  await button(page, "Listo").click();
  await expect(row).toContainText("E120");

  // Sin esperar a que esté lista: lo que falte se prepara al abrirla.
  await link(page, "Tocar").click();
  await load(page);
  expect(await first(page)).toBe("E");

  // Tocando también se puede cambiar, solo para ese día.
  await pause(page);
  await button(page, "1 de 1: Firme").click();
  await button(page, "Esta canción").click();
  await button(page, "Cambiar el tono o el tempo").click();
  await expect(page.getByRole("dialog")).toContainText("Solo en este repertorio.");
  await button(page, "C").click();
  await button(page, "Listo").click();
  await ready(page);
  expect(await first(page)).toBe("C");
  await pause(page);

  await button(page, "Volver al inicio").click();
  await expect(link(page, /^Firme/)).toContainText("D120 · 0:48");
  // Al otro día, el repertorio sigue como lo dejaron.
  await page.reload();
  await link(page, /^Cambiar /).click();
  await expect(row).toContainText("C120");
});

test("el himno de ejemplo también cambia de tono, y otro día sigue así", async ({ page }) => {
  await page.goto("/#pianista");
  await button(page, "En la cruz").click();
  await button(page, "Cambiar el tono o el tempo").click();
  await button(page, "B").click();
  await button(page, "Listo").click();
  await load(page);
  // La batería y el click son los mismos: no tienen notas.
  expect(await versions(page)).toHaveLength(10);
  await page.reload();
  await button(page, "En la cruz").click();
  await expect(page.getByRole("dialog")).toContainText("En B, a 84: un tono y medio más abajo");
});
