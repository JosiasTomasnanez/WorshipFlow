/** Un medley: partes de dos canciones, unidas en una sola. Se compara lo que quedó con las grabaciones. */
import type { Page } from "@playwright/test";
import { button, card, DOUBLE_TAP, expect, load, own, playing, saved, test, unfold } from "./help";
import { listen, loudest } from "./listen";

/** El primer compás de cada parte va en Re. La segunda canción se lleva a Mi. */
const BASS = { D: 146.83, E: 164.81 };

const link = (page: Page, name: string) => page.getByRole("link", { name, exact: true });
/** Las partes de una canción, para ir tocándolas. */
const parts = (page: Page, song: string) =>
  page.getByRole("group", { name: `Partes de ${song}` }).getByRole("button");
const order = (page: Page) =>
  page.getByRole("list", { name: "Orden del medley" }).getByRole("listitem");
const tracks = async (page: Page) =>
  Object.keys(await saved(page)).filter((name) => name.startsWith("cancion-"));

/** Dos canciones cargadas, y elegidas para el medley. */
async function chosen(page: Page) {
  await own(page, "Firme");
  await own(page, "Otra");
  await page.goto("/#cargar");
  await link(page, "Armar un medley").click();
  await button(page, "Elegir canciones").click();
  const sheet = page.getByRole("dialog", { name: "Agregar canciones" });
  await sheet.getByRole("button", { name: /^Firme/ }).click();
  await sheet.getByRole("button", { name: /^Otra/ }).click();
  await button(page, "Agregar 2 canciones").click();
  await expect(sheet).toBeHidden();
}

/**
 * Lo más que se aparta el bajo del medley del de la grabación, en los cuatro primeros compases de una parte. Las dos
 * van a 120 y a la misma frecuencia: tiene que ser la misma muestra.
 */
const apart = (page: Page, medley: number, original: number) =>
  page.evaluate(
    async ([medley, original]) => {
      type Kept = {
        title: string;
        tempo: { start: number }[];
        first: number;
        parts: { bar: number }[];
        tracks: { kind: string; file: string }[];
      };
      const songs = await new Promise<Kept[]>((resolve, reject) => {
        const request = indexedDB.open("worshipflow");
        request.onerror = () => reject(request.error);
        request.onsuccess = () => {
          const all = request.result.transaction("canciones").objectStore("canciones").getAll();
          all.onsuccess = () => resolve(all.result);
        };
      });
      const root = await navigator.storage.getDirectory();
      const folder = await root.getDirectoryHandle("pistas");
      const [rate, bar] = [44_100, 88_200];
      const part = async (title: string, which: number) => {
        const song = songs.find((one) => one.title === title) as Kept;
        const { file } = song.tracks.find(({ kind }) => kind === "bass") as { file: string };
        const bytes = await (await (await folder.getFileHandle(file)).getFile()).arrayBuffer();
        const sound = await new OfflineAudioContext(1, 1, rate).decodeAudioData(bytes);
        const from = song.tempo[0]?.start ?? 0;
        const start = Math.round(from * rate) + (song.first + (song.parts[which]?.bar ?? 0)) * bar;
        return sound.getChannelData(0).subarray(start, start + 4 * bar);
      };
      const [now, before] = await Promise.all([
        part("Firme + Otra", medley as number),
        part("Firme", original as number),
      ]);
      // Las pistas que se unen se guardan a la mitad, para que nada se pase al encimarse. El lector las devuelve.
      const half = (sample: number, at: number) => Math.abs(2 * sample - (before[at + 500] ?? 9));
      // Los primeros diez milisegundos se cruzan con lo de antes.
      return now.subarray(500).reduce((most, sample, at) => Math.max(most, half(sample, at)), 0);
    },
    [medley, original],
  );

test("se unen partes de dos canciones, y suenan justo donde van", async ({ page }) => {
  await listen(page);
  await chosen(page);
  const build = button(page, "Armar el medley");
  await expect(build).toBeDisabled();
  await parts(page, "Firme").nth(2).click();
  await expect(page.getByRole("status")).toHaveText("Falta sumar una parte de otra canción.");
  await button(page, "Tono y tempo de Otra").click();
  await button(page, "E").click();
  await button(page, "Listo").click();
  await parts(page, "Otra").nth(1).click();
  await parts(page, "Firme").nth(1).click();
  await expect(order(page)).toHaveText([
    ...["1Parte 3Firme · 8 compases", "2Parte 2Otra · 8 compases", "3Parte 2Firme · 8 compases"],
  ]);
  await expect(parts(page, "Firme").nth(1)).toContainText("Va en el 3");
  await expect(page.getByText("En las partes de «Otra» el pad se calla solo")).toBeVisible();

  // Se cierra la app antes de armarlo: queda como estaba.
  await page.waitForTimeout(600);
  await page.reload();
  await expect(order(page)).toHaveCount(3);
  await build.click();
  await expect(card(page, "Medley")).toContainText("Firme", { timeout: 30_000 });
  await expect(page.getByRole("textbox", { name: "Nombre de la canción" })).toHaveValue(
    "Firme + Otra",
  );
  await expect(card(page, "Partes")).toContainText("Dura 0:48");
  // Dos canciones de cuatro pistas, y las tres del medley: el click lo pone la app.
  expect(await tracks(page)).toHaveLength(11);
  expect(await apart(page, 0, 2)).toBeLessThan(0.0002);
  expect(await apart(page, 2, 1)).toBeLessThan(0.0002);

  await link(page, "Tocar").click();
  await load(page);
  await button(page, "Empezar").click();
  await expect(page.getByText("Compás 1 de 8")).toBeVisible({ timeout: 10_000 });
  await expect.poll(() => loudest(page, BASS)).toBe("D");
  await button(page, /^Siguiente ya/).click();
  await expect(playing(page)).toHaveText("Parte 2 · Otra", { timeout: 10_000 });
  await expect(page.getByText("Compás 1 de 8")).toBeVisible();
  await expect.poll(() => loudest(page, BASS), { intervals: [60] }).toBe("E");
});

test("se lo cambia, y sigue sonando aunque borren una de sus canciones", async ({ page }) => {
  await chosen(page);
  await parts(page, "Firme").nth(0).click();
  await parts(page, "Otra").nth(3).click();
  await page.getByRole("textbox", { name: "Nombre del medley" }).fill("Adoración");
  await button(page, "Armar el medley").click();
  const title = page.getByRole("textbox", { name: "Nombre de la canción" });
  await expect(title).toHaveValue("Adoración", { timeout: 30_000 });
  const before = await tracks(page);
  const setting = page.url();

  await link(page, "Cambiar las partes del medley").click();
  await button(page, "Mover Parte 4").press("ArrowUp");
  await parts(page, "Firme").nth(2).click();
  await expect(order(page)).toHaveText([/^1Parte 4Otra/, /^2Parte 1Firme/, /^3Parte 3Firme/]);
  await button(page, "Volver a armarlo").click();
  await expect(card(page, "Partes")).toContainText("Dura 0:32", { timeout: 30_000 });
  await expect(title).toHaveValue("Adoración");
  expect(page.url()).toBe(setting);
  // Lo de antes no queda ocupando lugar.
  const now = await tracks(page);
  expect(now).toHaveLength(before.length);
  expect(now.filter((name) => before.includes(name))).toHaveLength(8);

  await page.goto("/#inicio");
  await link(page, "Ajustar Otra").click();
  await unfold(button(page, "Borrar la canción"));
  await page.getByRole("dialog").getByRole("button", { name: "Borrar", exact: true }).click();
  await expect(link(page, "Ajustar Otra")).toBeHidden();
  await link(page, "Ajustar Adoración").click();
  await expect(card(page, "Medley")).toContainText("para cambiarlo tienen que estar sus canciones");
  await expect(link(page, "Cambiar las partes del medley")).toBeHidden();
  await link(page, "Tocar").click();
  await load(page);
  await button(page, "Empezar").click();
  await expect(page.getByText("Compás 2 de 4")).toBeVisible({ timeout: 12_000 });
});

test("si se arrepienten mientras se arma, no queda nada a medio hacer", async ({ page }) => {
  await chosen(page);
  const before = await saved(page);
  await parts(page, "Firme").nth(0).click();
  await parts(page, "Otra").nth(0).click();
  await button(page, "Tono y tempo de Otra").click();
  await button(page, "G").click();
  await button(page, "Listo").click();
  await button(page, "Armar el medley").click();
  await button(page, "Cancelar").click();
  await expect(order(page)).toHaveCount(2);
  await page.waitForTimeout(DOUBLE_TAP);
  await expect.poll(() => saved(page), { timeout: 10_000 }).toEqual(before);
  await button(page, "Empezar de nuevo").click();
  await expect(button(page, "Elegir canciones")).toBeVisible();
});
