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
/** Terminó, y volvió sola a la revisión. */
const separated = (page: Page, count: number) =>
  expect(card(page, "Pistas")).toContainText(`${count} pistas`, { timeout: 60_000 });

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
  await expect(page.getByText("Batería")).toBeVisible();
  await separated(page, 4);
  expect(new Set(asked).size).toBe(4);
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
  test.setTimeout(120_000);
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
