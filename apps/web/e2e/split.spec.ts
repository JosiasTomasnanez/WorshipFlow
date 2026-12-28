/** Una canción que vino entera, en un solo archivo, y se la separa en cuatro pistas. */
import type { Page } from "@playwright/test";
import { button, card, expect, load, saved, speech, test } from "./help";
import { listen, loudest } from "./listen";
import { whole } from "./multitrack";

const link = (page: Page, name: string) => page.getByRole("link", { name, exact: true });
const title = (page: Page) => page.getByRole("textbox", { name: "Nombre de la canción" });
const tracks = async (page: Page) => Object.keys(await saved(page)).sort();

/** Carga la canción entera, y queda en la pantalla para revisarla. */
async function loaded(page: Page, ...song: Parameters<typeof whole>) {
  await page.goto("/#cargar");
  await page.getByLabel("Elegir archivos").setInputFiles(whole(...song));
  await expect(title(page)).toHaveValue(song[0] ?? "Firme", { timeout: 60_000 });
}
const split = (page: Page) => button(page, "Separarla");
/** Escuchar un minuto de canción lleva casi otro, y en GitHub bastante más. */
const LONG = 240_000;
/** Terminó, y volvió sola a la revisión. */
const separated = (page: Page, count: number) =>
  expect(card(page, "Pistas")).toContainText(`${count} pistas`, { timeout: LONG });

/**
 * Se acuerda de lo que hay grabado, y lo compara con lo de antes. Las separadas se guardan a la mitad, para que ninguna
 * se pase: el lector de la app las devuelve a su volumen, y acá se las lee con el del navegador.
 */
const remember = (page: Page) =>
  page.evaluate(async () => {
    const root = await navigator.storage.getDirectory();
    const folder = await root.getDirectoryHandle("pistas");
    const names: string[] = [];
    for await (const name of folder.keys()) names.push(name);
    const sounds = await Promise.all(
      names.sort().map(async (name) => {
        const bytes = await (await (await folder.getFileHandle(name)).getFile()).arrayBuffer();
        const sound = await new OfflineAudioContext(1, 1, 44_100).decodeAudioData(bytes);
        return sound.getChannelData(0);
      }),
    );
    const kept = globalThis as { before?: Float32Array[] };
    const [before] = kept.before ?? [];
    kept.before = sounds;
    if (!before) return null;
    const power = (some: Float32Array) => some.reduce((sum, one) => sum + one * one, 0);
    const all = before.map((_, at) => sounds.reduce((sum, one) => sum + 2 * (one[at] ?? 0), 0));
    return {
      lengths: sounds.map(({ length }) => length - before.length),
      /** Cuánto difiere todo junto de la canción, en decibeles. */
      apart: 10 * Math.log10(power(all.map((one, at) => one - (before[at] ?? 0))) / power(before)),
    };
  });

test("una canción entera queda en cuatro pistas, y juntas suenan igual", async ({ page }) => {
  const asked: string[] = [];
  page.on("request", (request) => {
    if (/split-/.test(request.url())) asked.push(request.url());
  });
  await listen(page);
  await page.goto("/#cargar");
  await loaded(page, "Firme", await speech(page));
  await title(page).fill("Firme y entera");
  expect(await remember(page)).toBeNull();
  // Lo que hace falta para separar pesa mucho: hasta que alguien lo usa, no se baja.
  expect(asked).toEqual([]);

  await link(page, "Separar los instrumentos").click();
  await split(page).click();
  await expect(page.getByText(/^Escuchando qué toca cada uno\. Falta/)).toBeVisible({
    timeout: LONG,
  });
  await separated(page, 4);
  expect(new Set(asked).size).toBe(1);
  // Lo que ya le habían puesto sigue, y no se ofrece otra vez.
  await expect(title(page)).toHaveValue("Firme y entera");
  await expect(link(page, "Separar los instrumentos")).toHaveCount(0);
  await button(page, "Ver qué es cada una").click();
  for (const name of [/^Voz.*Voces/, /^Batería/, /^Bajo/, /^Lo demás/]) {
    await expect(card(page, "Pistas").getByRole("button", { name })).toBeVisible();
  }

  // La de antes ya no ocupa lugar, y tampoco lo que se usó para trabajar.
  expect(await tracks(page)).toHaveLength(4);
  const now = await remember(page);
  expect(now?.lengths).toEqual([0, 0, 0, 0]);
  expect(now?.apart).toBeLessThan(-50);

  await link(page, "Tocar").click();
  await load(page);
  await button(page, "Empezar").click();
  await expect.poll(() => loudest(page, { D: 146.83, A: 110 }), { timeout: 15_000 }).toBe("D");
});

test("si se corta o se arrepienten queda como estaba, y después anda sin internet", async ({
  page,
  context,
}) => {
  test.setTimeout(3 * LONG);
  // El navegador anota que no hay internet, y está bien.
  page.removeAllListeners("console");
  const forget = async () => (await context.newCDPSession(page)).send("Network.clearBrowserCache");
  await page.goto("/");
  await expect(page.getByText("Ya funciona sin internet")).toBeVisible({ timeout: 30_000 });
  await forget();
  await context.setOffline(true);
  // En un Chrome de 2023 el corte simulado no alcanza a lo que pide un hilo.
  await context.route(/\/split-/, (route) => route.abort());
  await loaded(page);
  const before = await saved(page);
  await link(page, "Separar los instrumentos").click();
  await split(page).click();
  await expect(page.getByRole("alert")).toContainText("Conectate a internet");
  expect(await saved(page)).toEqual(before);

  await context.setOffline(false);
  await context.unroute(/\/split-/);
  await split(page).click();
  await button(page, "Cancelar").click();
  await expect(split(page)).toBeVisible();
  await expect.poll(() => saved(page)).toEqual(before);

  // Esta no tiene quien cante: la pista vacía no queda.
  await split(page).click();
  await separated(page, 3);
  await button(page, "Ver qué es cada una").click();
  await expect(page.getByText("La canción no tiene: Voz.")).toBeVisible();

  await forget();
  await context.setOffline(true);
  await loaded(page, "Otra");
  await link(page, "Separar los instrumentos").click();
  await split(page).click();
  await separated(page, 3);
});

/** Cómo va, según lo que dice el inicio. */
const news = (page: Page) => page.getByRole("list", { name: "Separando" });
/** Los pedazos que ya escuchó enteros. */
const noted = async (page: Page) =>
  Object.entries(await saved(page)).filter(([name, size]) => name.startsWith("notas-") && size > 0);

test("mientras separa se usa la app para otra cosa, y si la cierran retoma", async ({
  page,
  context,
}) => {
  test.setTimeout(2 * LONG);
  // Con poca memoria escucha de a dos pedazos: cuando están los primeros, faltan otros.
  await context.addInitScript(() =>
    Object.defineProperty(navigator, "deviceMemory", { value: 4, configurable: true }),
  );
  await loaded(page);
  await link(page, "Separar los instrumentos").click();
  await split(page).click();
  await expect(page.getByText("Escuchando qué toca cada uno")).toBeVisible();
  await link(page, "Volver").click();

  // Se la puede ir corrigiendo, y sabe que se está separando.
  await expect(card(page, "Se está separando")).toContainText(/Separando, \d+ %/);
  await title(page).fill("Firme y mientras tanto");
  await title(page).blur();
  await link(page, "Inicio").click();
  await expect.poll(() => noted(page), { timeout: LONG }).not.toEqual([]);

  // Tocando no trabaja: todo el equipo es para eso.
  await page
    .getByRole("link", { name: /^Firme y mientras tanto/ })
    .last()
    .click();
  await load(page);
  // El navegador le da dos segundos a un hilo para que termine por las buenas.
  await page.waitForTimeout(2500);
  const quiet = await saved(page);
  await page.waitForTimeout(1500);
  expect(await saved(page)).toEqual(quiet);
  await page.goto("/");
  await expect(news(page)).toContainText(/Separando, \d+ %/);
  const written = await noted(page);
  expect(written).not.toEqual([]);

  // Cerrar la app y volver a abrirla: lo que ya había escuchado no se pierde.
  await page.close();
  const again = await context.newPage();
  await again.goto("/");
  await expect(news(again)).toContainText("Firme y mientras tanto");
  await expect(news(again)).toContainText(/Separando, [1-9]\d* %/);
  expect(await noted(again)).toEqual(expect.arrayContaining(written));
  await expect(news(again)).toContainText("Ya está separada", { timeout: LONG });
  expect(await tracks(again)).toHaveLength(3);
  await news(again).getByRole("link").click();
  await expect(title(again)).toHaveValue("Firme y mientras tanto");
  await expect(card(again, "Pistas")).toContainText("3 pistas");
  await link(again, "Inicio").click();
  await expect(news(again)).toHaveCount(0);
});

test("lo que se corrige justo cuando termina no se pierde, ni la deja como estaba", async ({
  page,
}) => {
  test.setTimeout(2 * LONG);
  await loaded(page);
  await link(page, "Separar los instrumentos").click();
  await split(page).click();
  await link(page, "Volver").click();
  // Se le cambia algo sin parar, hasta después de que termine.
  await expect(card(page, "Se está separando")).toBeVisible();
  let times = 0;
  while (await card(page, "Se está separando").isVisible()) {
    await title(page).fill(`Firme ${++times}`);
    await title(page).blur();
  }
  await separated(page, 3);
  await title(page).fill("Firme final");
  await title(page).blur();
  await expect.poll(() => tracks(page)).toHaveLength(3);
  await page.reload();
  await expect(title(page)).toHaveValue("Firme final");
  await expect(card(page, "Pistas")).toContainText("3 pistas");
  await link(page, "Tocar").click();
  await load(page);
});
