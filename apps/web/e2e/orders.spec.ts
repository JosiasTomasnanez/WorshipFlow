import type { Page } from "@playwright/test";
import {
  button,
  card,
  DOUBLE_TAP,
  expect,
  load,
  own,
  playing,
  rows,
  SONG,
  stored,
  test,
} from "./help";
import { heard, listen } from "./listen";

/** Las partes, tocando, en el orden en que van. */
const map = (page: Page) =>
  page.getByRole("group", { name: "Partes de la canción" }).getByRole("button");

/** Las partes del orden que se está armando. */
const order = (page: Page) => page.getByRole("group", { name: "Así va a ir" }).getByRole("button");

test("la canción va en otro orden cuando lo eligen, y el de siempre no cambia", async ({
  page,
}) => {
  const usual = ["Intro", "Verso 1", "Coro", "Interludio", "Verso 2", "Coro", "Coro", "Final"];
  const short = usual.slice(2);
  await listen(page);
  await page.goto("/#pianista");
  await load(page);
  await expect(map(page)).toHaveText(usual);

  // Se arma uno corto, que empieza igual que el de siempre.
  await button(page, "En la cruz").click();
  await button(page, "Tocarla en otro orden").click();
  await button(page, "Corto").click();
  await expect(order(page)).toHaveText(usual);
  await page.waitForTimeout(DOUBLE_TAP);
  await button(page, "Quitar").click();
  await button(page, "Quitar").click();
  await button(page, "Listo").click();
  await expect(map(page)).toHaveText(short);
  await expect(button(page, "Empezar")).toBeVisible({ timeout: 30_000 });
  await page.waitForTimeout(DOUBLE_TAP);
  await button(page, "Empezar").click();
  await expect(playing(page)).toContainText("Coro");
  await expect(page.getByText("Compás 2 de 8")).toBeVisible({ timeout: 10_000 });
  expect((await heard(page)).left).toBeGreaterThan(0.05);

  // Al volver otro día va como siempre, y el corto sigue estando para elegirlo.
  await page.reload();
  await load(page);
  await expect(map(page)).toHaveText(usual);
  await button(page, "Orden").click();
  await button(page, /^Corto/).click();
  await expect(map(page)).toHaveText(short);
  await expect(button(page, "Empezar")).toBeVisible({ timeout: 30_000 });
  await page.waitForTimeout(DOUBLE_TAP);

  // Si se borra el que iba, va como siempre.
  await button(page, "Orden").click();
  await button(page, "Cambiar Corto").click();
  await button(page, "Borrarlo").click();
  await button(page, "Borrar").click();
  await expect(map(page)).toHaveText(usual);
});

/** Los órdenes que quedaron guardados con las canciones propias. */
const kept = (page: Page) =>
  page.evaluate(
    () =>
      new Promise<string[]>((resolve, reject) => {
        const request = indexedDB.open("worshipflow");
        request.onerror = () => reject(request.error);
        request.onsuccess = () => {
          const base = request.result;
          const all = base.transaction("canciones").objectStore("canciones").getAll();
          all.onsuccess = () => {
            base.close();
            const others = all.result.flatMap((song) => song.others ?? []);
            resolve(others.map((one: { name: string }) => one.name));
          };
        };
      }),
  );

test("en un repertorio, una canción va en un orden que vale solo ese día", async ({ page }) => {
  await own(page, "Firme");
  await page.getByRole("link", { name: /^Armar un repertorio/ }).click();
  await page.getByLabel("Día").fill("2031-01-05");
  await button(page, "Agregar canciones").click();
  await button(page, /^Firme/).click();
  await button(page, "Agregar 1 canción").click();
  await button(page, /^1 ?Firme/).click();
  await button(page, "Orden").click();
  await expect(order(page)).toHaveText(["Parte 1", "Parte 2", "Parte 3", "Parte 4"]);
  await page.waitForTimeout(DOUBLE_TAP);
  await order(page).filter({ hasText: "Parte 3" }).click();
  await button(page, "Una vez más").click();
  await button(page, "Listo").click();
  await expect(page.getByText("¿Va a ir así siempre?")).toBeVisible();
  await page.waitForTimeout(DOUBLE_TAP);
  await button(page, "Solo esta vez").click();
  await expect(rows(page)).toContainText("1:04Solo esta vez");

  // Aunque se cierre enseguida no se pierde, y sola va como siempre.
  await page.goto("/");
  await page.reload();
  await expect(page.getByRole("link", { name: /^Firme/ })).toContainText("0:48");
  await expect(page.getByRole("region", { name: "Repertorios" })).toContainText("1 canción · 1:04");
  await page.getByRole("link", { name: /^Tocar / }).click();
  await expect(map(page)).toHaveText(["Parte 1", "Parte 2", "Parte 3", "Parte 3", "Parte 4"]);

  // Para tocarla también se elige cuál va. Si arman otro para esta vez, va en lugar del que había.
  const others = async () => {
    await button(page, "1 de 1: Firme").click();
    await button(page, "Esta canción").click();
    await button(page, "Tocarla en otro orden").click();
  };
  await others();
  await button(page, /^Siempre/).click();
  await expect(map(page)).toHaveCount(4);
  await others();
  await button(page, "Cambiar Siempre").click();
  await expect(order(page)).toHaveCount(4);
  await page.waitForTimeout(DOUBLE_TAP);
  await button(page, "Quitar").click();
  await button(page, "Listo").click();
  await page.waitForTimeout(DOUBLE_TAP);
  await button(page, "Solo esta vez").click();
  await expect(map(page)).toHaveText(["Parte 2", "Parte 3", "Parte 4"]);
  expect(await kept(page)).toEqual(["Domingo 5 de enero"]);
  await button(page, "Volver al inicio").click();

  // En el que se repite otro día va igual. Si después cambian el primero, pregunta por los dos.
  await page.getByRole("link", { name: "Cambiar Domingo 5 de enero de 2031" }).click();
  await button(page, "Repetirlo otro día").click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Domingo 12 de enero de 2031");
  await expect(rows(page)).toContainText("0:40Domingo 5 de enero");
  await page.goBack();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Domingo 5 de enero de 2031");
  await button(page, /^1 ?Firme/).click();
  await button(page, "Orden").click();
  await button(page, "Cambiar Solo esta vez").click();
  await button(page, "Cambiar el orden").click();
  await page.waitForTimeout(DOUBLE_TAP);
  await button(page, "Una vez más").click();
  await button(page, "Listo").click();
  await expect(page.getByText("¿Cambia «Domingo 5 de enero» en todos lados?")).toBeVisible();
  await page.waitForTimeout(DOUBLE_TAP);
  await button(page, "Solo esta vez").click();
  await expect(rows(page)).toContainText("0:56Solo esta vez");
  expect(await kept(page)).toHaveLength(2);

  // Al borrarlo se va el suyo, y queda el que usa el otro.
  await button(page, "Borrar el repertorio").click();
  await button(page, "Borrar").click();
  await expect(page.getByRole("region", { name: "Repertorios" })).toContainText("1 canción · 0:40");
  expect(await kept(page)).toEqual(["Domingo 5 de enero"]);

  // Con un nombre queda para otras veces. Sin él, se va con el último repertorio que lo usa.
  await page.getByRole("link", { name: "Cambiar Domingo 12 de enero de 2031" }).click();
  await button(page, /^1 ?Firme/).click();
  await button(page, "Orden").click();
  await button(page, "Armar otro").click();
  await button(page, "Largo").click();
  await expect(order(page)).toHaveCount(3);
  await page.waitForTimeout(DOUBLE_TAP);
  await button(page, "Una vez más").click();
  await button(page, "Listo").click();
  await expect(rows(page)).toContainText("0:56Largo");
  await button(page, "Borrar el repertorio").click();
  await button(page, "Borrar").click();
  await expect(page.getByRole("link", { name: /^Armar un repertorio/ })).toBeVisible();
  await expect.poll(() => kept(page)).toEqual(["Largo"]);
  await page.getByRole("link", { name: "Ajustar Firme" }).click();
  await expect(card(page, "Partes")).toContainText("LargoOtros órdenes");
});

test("si salen sin armarlo, el que tenía nombre no queda, se entre por donde se entre", async ({
  page,
}) => {
  await stored(page, { canciones: [SONG] });
  await page.goto("/");
  await page.getByRole("link", { name: /^Armar un repertorio/ }).click();
  await button(page, "Agregar canciones").click();
  await button(page, /^En la cruz/).click();
  await button(page, "Agregar 1 canción").click();

  // Desde el repertorio. Al salir sigue en el que estaba.
  await button(page, /^1 ?En la cruz/).click();
  await button(page, "Orden").click();
  await page.waitForTimeout(DOUBLE_TAP);
  await button(page, "Quitar").click();
  await button(page, "Quitar").click();
  await button(page, "Listo").click();
  await page.waitForTimeout(DOUBLE_TAP);
  await button(page, "Solo esta vez").click();
  await expect(rows(page)).toContainText("1:48Solo esta vez");
  await button(page, /^1 ?En la cruz/).click();
  await button(page, "Orden").click();
  await button(page, "Armar otro").click();
  await button(page, "Corto").click();
  await expect(order(page)).toHaveCount(6);
  await button(page, "Salir").click();
  await expect(rows(page)).toContainText("1:48Solo esta vez");
  await button(page, /^1 ?En la cruz/).click();
  await button(page, "Orden").click();
  const orders = page.getByRole("list", { name: "Órdenes" }).getByRole("listitem");
  await expect(orders).toContainText(["Siempre", "Solo esta vez"]);

  // Desde la canción sola: el de ese repertorio no aparece, y no queda ninguno para elegir.
  await page.goto("/#pianista");
  for (const _ of ["la primera vez", "y la segunda"]) {
    await button(page, "En la cruz").click();
    await button(page, "Tocarla en otro orden").click();
    await button(page, "Largo").click();
    await expect(order(page)).toHaveCount(8);
    await button(page, "Salir").click();
    await expect(map(page)).toHaveCount(8);
  }

  // Y al ajustar una propia.
  await page.goto("/#ajustar/vieja");
  await button(page, "Otros órdenes").click();
  await button(page, "Corto").click();
  await expect(order(page)).toHaveText(["Verso"]);
  await button(page, "Salir").click();
  await expect(card(page, "Partes")).toContainText("Un solo ordenOtros órdenes");
  expect(await kept(page)).toEqual([]);
});

test("con muchas canciones se las acomoda y se busca, y al volver se sigue por donde iba", async ({
  page,
}) => {
  const names = ["Alabaré", "Bendito", "Castillo", "Digno", "Eterno", "Firme", "Grande", "Hosanna"];
  const keys = ["G", "", "Dm", "D", "C", "A", "Bb", "E"];
  const songs = names.map((title, index) => ({
    ...{ ...SONG, id: title, title, key: keys[index] },
    tempo: SONG.tempo.map((run) => ({ ...run, bpm: 140 - index * 10 })),
  }));
  const setlist = (date: string, ...songs: string[]) => ({
    ...{ id: date, added: 1, name: "", date },
    entries: songs.map((song) => ({ id: song, song, title: song, note: "", pass: "wait" })),
  });
  await stored(page, {
    canciones: [...songs, { ...SONG, title: "Yo te busco", key: "F" }],
    repertorios: [setlist("2024-03-03", "Digno"), setlist("2024-03-10", "Bendito", "Eterno")],
  });
  await page.goto("/");
  const list = page.getByRole("region", { name: "Canciones" }).getByRole("listitem");
  const first = async (count: number) =>
    (await list.allInnerTexts()).slice(0, count).map((text) => text.split("\n")[0]);
  await expect(list).toHaveCount(9);
  expect(await first(3)).toEqual(["Alabaré", "Bendito", "Castillo"]);
  await button(page, "Tono").click();
  await expect.poll(() => first(3)).toEqual(["Eterno", "Digno", "Castillo"]);
  await button(page, "Tempo").click();
  await expect.poll(() => first(2)).toEqual(["Hosanna", "Grande"]);
  await button(page, "Última vez").click();
  await expect.poll(() => first(1)).toEqual(["Alabaré"]);
  await expect(list.first()).toContainText("Todavía no se tocó");
  await expect(list.last()).toContainText(/Eterno.*hace \d+ años?/s);

  await page.getByRole("searchbox").fill("re");
  await expect.poll(() => first(9)).toEqual(["Alabaré", "Digno"]);
  await page.getByRole("searchbox").fill("rem");
  await expect.poll(() => first(9)).toEqual(["Castillo"]);
  await page.getByRole("searchbox").fill("");
  await expect(list).toHaveCount(9);

  // Se acuerda de cómo la dejaron. Lo nuevo se abre por arriba, y a lo de antes se vuelve donde estaba.
  await page.addInitScript(() => {
    addEventListener("click", () => Object.assign(globalThis, { left: Math.round(scrollY) }), true);
  });
  await page.reload();
  await expect(button(page, "Última vez")).toHaveAttribute("aria-pressed", "true");
  // Mientras se guarda para usar sin internet, el aviso de arriba ocupa un renglón más.
  await expect(page.getByText("Ya funciona sin internet")).toBeVisible({ timeout: 30_000 });
  const at = () => page.evaluate(() => Math.round(scrollY));
  /** Por dónde iba la pantalla justo al tocar: para llegar al botón, la prueba también la desliza. */
  const left = () => page.evaluate(() => (globalThis as unknown as { left: number }).left);
  await page.getByRole("link", { name: "Ajustar Eterno" }).click();
  const home = await left();
  expect(home).toBeGreaterThan(300);
  await expect(card(page, "Partes")).toBeVisible();
  expect(await at()).toBe(0);
  await page.getByRole("link", { name: "Cortar y ordenar" }).click();
  const adjusting = await left();
  await button(page, "Salir").click();
  await expect(card(page, "Partes")).toBeVisible();
  expect(await at()).toBe(adjusting);
  await page.getByRole("link", { name: "Inicio" }).click();
  await expect(list).toHaveCount(9);
  expect(await at()).toBe(home);
});
