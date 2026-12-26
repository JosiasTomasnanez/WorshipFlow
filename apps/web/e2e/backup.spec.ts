import { readFile } from "node:fs/promises";
import type { Page } from "@playwright/test";
import { another, button, choose, expect, own, saved, test } from "./help";

interface Saved {
  name: string;
  mimeType: string;
  buffer: Buffer;
}

/** Guarda el archivo que está listo. */
async function keep(page: Page, name: RegExp): Promise<Saved> {
  const save = button(page, name);
  await expect(save).toBeEnabled({ timeout: 60_000 });
  const [file] = await Promise.all([page.waitForEvent("download"), save.click()]);
  return {
    name: file.suggestedFilename(),
    mimeType: "application/zip",
    buffer: await readFile(await file.path()),
  };
}

const heading = (page: Page) => page.getByRole("heading", { level: 1 });
const choice = (page: Page, name: RegExp) => page.getByRole("checkbox", { name });
const sizes = async (page: Page) =>
  Object.entries(await saved(page))
    .filter(([name]) => name.startsWith("cancion-"))
    .map(([, size]) => size)
    .sort();

test("se guarda todo, la próxima solo lo nuevo, y en otro equipo se recupera como estaba", async ({
  page,
  browser,
}) => {
  await own(page, "Firme");
  await own(page, "Santo");
  await expect(page.getByRole("link", { name: /^Copia de todo/ })).toContainText("2 sin guardar");
  await page.getByRole("link", { name: /^Armar un repertorio/ }).click();
  await page.getByRole("textbox", { name: "Nombre del repertorio" }).fill("Santa Cena");
  await button(page, "Agregar canciones").click();
  await button(page, /^Santo/).click();
  await button(page, "Agregar 1 canción").click();

  await page.goto("/#copia");
  await expect(page.getByText("Todavía no guardaste ninguna.")).toBeVisible();
  await button(page, /^Guardar 2 canciones, \d+ MB$/).click();
  const first = await keep(page, /^Guardar el archivo, \d+ MB$/);
  expect(first.name).toMatch(/^Copia \d{4}\.\d\d\.\d\d \(WorshipFlow\)\.zip$/);
  await expect(heading(page)).toHaveText("Copia guardada");
  await page.getByRole("link", { name: "Listo" }).click();
  await expect(page.getByRole("link", { name: /^Copia de todo/ })).toHaveText("Copia de todo");

  // Una cambia, llega otra, y la que quedó igual no hace falta de nuevo.
  await page.getByRole("link", { name: "Ajustar Firme" }).click();
  await page.getByRole("textbox", { name: "Nombre de la canción" }).fill("Firme, la nuestra");
  await own(page, "Digno");
  await page.goto("/#copia");
  await expect(
    page.getByText(/^La última es del .* Desde entonces hay una canción nueva y cambió una\.$/),
  ).toBeVisible();
  await expect(choice(page, /^Santo/)).not.toBeChecked();
  await expect(choice(page, /^Digno/)).toBeChecked();
  await expect(choice(page, /^Firme, la nuestra/)).toBeChecked();
  await button(page, /^Guardar 2 canciones/).click();
  const second = await keep(page, /^Guardar el archivo/);
  await expect(heading(page)).toHaveText("Copia guardada");

  // Se rompió el equipo. En otro se eligen todas juntas, y no importa en qué orden: queda lo más nuevo.
  const other = await another(browser);
  await other.goto("/#cargar");
  await other
    .getByLabel("Elegir archivos")
    .setInputFiles([second, { ...first, name: `De antes ${first.name}` }]);
  await expect(other.getByText("3 canciones y un repertorio.")).toBeVisible({ timeout: 60_000 });
  await other.getByRole("link", { name: "Ver todo en el inicio" }).click();
  for (const name of [/^Digno/, /^Firme, la nuestra/, /^Santo/]) {
    await expect(other.getByRole("link", { name }).first()).toBeVisible();
  }
  await expect(other.getByRole("link", { name: "Ajustar Firme", exact: true })).toHaveCount(0);
  await expect(other.getByRole("region", { name: "Repertorios" })).toContainText("Santa Cena");
  expect(await sizes(other)).toEqual(await sizes(page));
  await other.context().close();
});

/** Muchas canciones chicas: la misma, con una sola pista. */
const crowd = (page: Page, count: number) =>
  page.evaluate(
    (count) =>
      new Promise<void>((resolve, reject) => {
        const request = indexedDB.open("worshipflow");
        request.onerror = () => reject(request.error);
        request.onsuccess = () => {
          const work = request.result.transaction("canciones", "readwrite");
          const songs = work.objectStore("canciones");
          songs.getAll().onsuccess = ({ target }) => {
            const [song] = (target as IDBRequest).result;
            const tracks = song.tracks.filter(({ name }: { name: string }) => name === "Click");
            songs.put({ ...song, tracks });
            for (let number = 2; number <= count; number++) {
              const title = `Canción ${number}`;
              songs.put({ ...song, tracks, title, id: `copia-${number}` });
            }
          };
          work.oncomplete = () => {
            request.result.close();
            resolve();
          };
        };
      }),
    count,
  );

test("si no entra en un archivo, van varios de a uno, y se puede dejar por la mitad", async ({
  page,
  browser,
}) => {
  await page.goto("/#cargar");
  await choose(page, "Firme");
  await crowd(page, 62);
  await page.goto("/#copia");
  await page.reload();
  await expect(page.getByText("Va en 2 archivos, que se guardan de a uno.")).toBeVisible();
  await button(page, /^Guardar 62 canciones/).click();
  await expect(heading(page)).toHaveText("Archivo 1 de 2");
  const first = await keep(page, /^Guardar el 1 de 2/);
  expect(first.name).toMatch(/, 1 de 2 \(WorshipFlow\)\.zip$/);
  await expect(heading(page)).toHaveText("Archivo 2 de 2");
  await expect(page.getByText("El primero ya está guardado.")).toBeVisible();

  // Se fueron antes del segundo: la próxima sigue desde ahí.
  await page.goto("/#inicio");
  await page.goto("/#copia");
  await button(page, /^Guardar 2 canciones/).click();
  const second = await keep(page, /^Guardar el archivo/);
  await expect(heading(page)).toHaveText("Copia guardada");

  const other = await another(browser);
  await other.goto("/#cargar");
  await other
    .getByLabel("Elegir archivos")
    .setInputFiles([first, { ...second, name: `Otra ${second.name}` }]);
  await expect(heading(other)).toHaveText("Se cargaron 62 canciones", { timeout: 90_000 });
  await other.context().close();
});
