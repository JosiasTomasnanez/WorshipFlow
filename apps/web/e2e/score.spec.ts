import type { Page } from "@playwright/test";
import {
  box,
  button,
  card,
  DOUBLE_TAP,
  expect,
  load,
  playing,
  rows,
  saved,
  stored,
  test,
} from "./help";
import { heard, listen, loudest } from "./listen";
import { broken, cut, SIZES } from "./looks";

/** Una hoja como las que se pasan los músicos, de una canción inventada. */
const SHEET = `Barrilete - Grupo de Prueba
Tempo: 120

Intro: D | A | Bm | G

Verso 1
D              A
Sube con el viento
Bm             G
sube sin apuro

Coro x2
   G        D
Y no se cae más
   A        D
y no se cae más

Verso 2
Gira con el viento
gira sin apuro

Coro`;

/** Lo que suena una sola nota de las cuerdas, por lo bajo. */
const FAINT = 0.005;

/** Las partes, en el orden en que se tocan. */
const order = (page: Page) =>
  page.getByRole("list", { name: "Orden de la canción" }).getByRole("listitem");
/** Los compases de la parte que se está mirando. */
const bar = (page: Page, number: number) => page.getByRole("button", { name: `Compás ${number}:` });

/** Las pistas de canciones propias que hay en el equipo, y cuánto ocupa cada una. */
const tracks = async (page: Page) =>
  Object.fromEntries(
    Object.entries(await saved(page).catch(() => ({}))).filter(([name]) =>
      name.startsWith("cancion-"),
    ),
  );
const numbers = async (page: Page) =>
  Object.keys(await tracks(page))
    .map((name) => Number(/-(\d+)\.flac$/.exec(name)?.[1]))
    .sort((one, other) => one - other);

async function paste(page: Page, text: string) {
  await page.getByRole("textbox", { name: "Letra y acordes" }).fill(text);
  await button(page, "Seguir").click();
}

/** Deja tocando solo a estos. */
async function only(page: Page, ...names: string[]) {
  for (const one of await page.getByRole("switch").all()) {
    const on = (await one.getAttribute("aria-checked")) === "true";
    if (on !== names.includes((await one.textContent()) ?? "")) await one.click();
  }
}

/** Arma la canción y espera a que esté lista. De ahí se la toca, o se vuelve al repertorio. */
async function build(page: Page, name = "Armar la canción") {
  await button(page, name).click();
  await expect(page.getByRole("link", { name: /^(Tocar|Listo)$/ })).toBeVisible({
    timeout: 90_000,
  });
}

test("con la letra y los acordes se arma una canción, y se toca sin internet", async ({
  page,
  context,
}) => {
  await listen(page);
  await page.goto("/");
  await expect(page.getByText("Ya funciona sin internet")).toBeVisible({ timeout: 30_000 });
  // Los instrumentos se guardan después: pesan más que toda la app, y para tocar no hacen falta.
  await expect
    .poll(
      () =>
        page.evaluate(async () => {
          const kept = await Promise.all(
            (await caches.keys()).map(async (name) => (await caches.open(name)).keys()),
          );
          return kept.flat().some(({ url }) => url.endsWith(".bin"));
        }),
      { timeout: 30_000 },
    )
    .toBe(true);
  await (await context.newCDPSession(page)).send("Network.clearBrowserCache");
  await context.setOffline(true);

  await page.getByRole("link", { name: /^Cargar una canción/ }).click();
  await page.getByRole("link", { name: "Armarla con los acordes" }).click();
  await paste(page, SHEET);

  // Reconoció todo lo que traía.
  await expect(page.getByRole("textbox", { name: "Nombre de la canción" })).toHaveValue(
    "Barrilete",
  );
  await expect(page.getByRole("textbox", { name: "De quién es" })).toHaveValue("Grupo de Prueba");
  await expect(card(page, "Tempo").getByRole("textbox")).toHaveValue("120");
  await expect(card(page, "Tono")).toContainText("Dmayor");
  // A ese tempo supone renglones de cuatro compases. Estos duran la mitad.
  await expect(order(page).nth(1)).toContainText("8 compases");
  await button(page, "2").click();
  await expect(order(page)).toHaveText([
    /^Intro4 compasesD | A | Bm | G/,
    /^Verso 14 compasesSube con el viento/,
    /^Coro4 compasesY no se cae más/,
    /^Coro4 compasesY no se cae más/,
    /^Verso 24 compasesGira con el viento/,
    /^Coro4 compasesY no se cae más/,
    /^Final1 compásD/,
  ]);

  // Un acorde está mal: se lo toca y se lo cambia.
  await order(page)
    .nth(1)
    .getByRole("button", { name: /^Verso 1/ })
    .click();
  await expect(bar(page, 3)).toHaveAccessibleName("Compás 3: Bm");
  await bar(page, 3).click();
  await page.getByRole("textbox", { name: "Acordes, compás 3" }).fill("mim7");
  await expect(bar(page, 3)).toHaveAccessibleName("Compás 3: Em7");
  await button(page, "Listo").click();

  await build(page);
  await expect(card(page, "Partes").getByRole("listitem")).toHaveCount(7);
  expect(await numbers(page)).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
  await page.getByRole("link", { name: "Tocar", exact: true }).click();
  await load(page);
  await button(page, "Empezar").click();
  await expect(playing(page)).toContainText("Intro");
  await expect(page.getByText("Compás 2 de 4")).toBeVisible({ timeout: 10_000 });
  const { left, right } = await heard(page);
  expect(Math.min(left, right)).toBeGreaterThan(0.1);
  await expect(playing(page)).toContainText("Verso 1", { timeout: 10_000 });
  await expect(page.getByText("Sube con el").first()).toBeVisible();
  await expect(page.getByText("Em7")).toBeVisible();
});

test("la banda toca los acordes que se escribieron, y se vuelve a armar solo lo que cambió", async ({
  page,
}) => {
  await listen(page);
  await page.goto("/#armar/nueva");
  // Dos acordes sin ninguna nota en común, para que se note cuál suena.
  await paste(page, "Verso\nC | C | C | C\n\nCoro\nF# | F# | F# | F#");
  const notes = { C: 261.63, "F#": 369.99 };
  await only(page, "Cuerdas", "Bajo");
  for (const [at, name] of ["Verso", "Coro"].entries()) {
    await order(page)
      .nth(at)
      .getByRole("button", { name: new RegExp(`^${name}`) })
      .click();
    await button(page, "Con todo").click();
    await expect(page.getByText("Tocan todos.")).toBeVisible();
    await button(page, "Listo").click();
  }
  await build(page);
  expect(await numbers(page)).toEqual([0, 1]);
  const first = await tracks(page);

  await button(page, "Escuchar Verso").click();
  await expect.poll(() => loudest(page, notes, FAINT), { timeout: 10_000 }).toBe("C");
  await button(page, "Escuchar Coro").click();
  await expect.poll(() => loudest(page, notes, FAINT), { timeout: 10_000 }).toBe("F#");
  await button(page, "Pausa").click();

  // Se suma uno: los otros dos ya estaban.
  const again = page.getByRole("link", { name: "Cambiar acordes, letra o banda" });
  await again.click();
  await page.getByRole("switch", { name: "Piano" }).click();
  await build(page, "Volver a armarla");
  expect(await tracks(page)).toMatchObject(first);
  expect(await numbers(page)).toHaveLength(3);

  // En otro tono cambian todos, y los de antes no ocupan más lugar. Termina en F#: ese era el tono.
  await again.click();
  await expect(card(page, "Tono")).toContainText("F#mayor");
  await card(page, "Tono").getByRole("button", { name: "Cambiar" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "D", exact: true }).click();
  await build(page, "Volver a armarla");
  expect(await numbers(page)).toHaveLength(3);
  for (const old of Object.keys(first)) expect(await tracks(page)).not.toHaveProperty([old]);
  await expect(card(page, "Tono")).toContainText("Dmayor");
  await button(page, "Escuchar Coro").click();
  await expect
    .poll(() => loudest(page, { C: notes.C, D: 293.66 }, FAINT), { timeout: 10_000 })
    .toBe("D");
});

test("lo que se estaba escribiendo no se pierde, y del repertorio se vuelve al repertorio", async ({
  page,
}) => {
  await stored(page, {
    repertorios: [
      { ...{ id: "domingo", added: 1, name: "", date: "2031-01-05" }, entries: [] },
    ] as never,
    canciones: [],
  });
  await page.goto("/#cargar/repertorio/domingo");
  await page.getByRole("link", { name: "Armarla con los acordes" }).click();
  await paste(page, SHEET);
  await only(page, "Piano");
  await order(page)
    .nth(6)
    .getByRole("button", { name: /^Final/ })
    .click();
  await button(page, "Sacarla").click();
  await expect(order(page)).toHaveCount(6);
  // Se cerró la app antes de armarla.
  await page.goto("/");
  await page.reload();
  await page.goto("/#armar/nueva/repertorio/domingo");
  await expect(order(page)).toHaveCount(6);
  await expect(page.getByRole("switch", { checked: true })).toHaveText(["Piano"]);

  // Arrepentirse a la mitad la deja como estaba.
  await button(page, "Armar la canción").click();
  await button(page, "Cancelar").click();
  await expect(order(page)).toHaveCount(6);
  await expect.poll(() => numbers(page)).toEqual([]);

  await build(page);
  await page.getByRole("link", { name: "Listo" }).click();
  await expect(rows(page)).toHaveText([/Barrilete/]);
  // Ya está armada: la próxima empieza de cero.
  await page.goto("/#armar/nueva");
  await expect(page.getByRole("textbox", { name: "Letra y acordes" })).toHaveValue("");
});

test("la pantalla para armarla entra en cualquier equipo", async ({ page }) => {
  await page.goto("/#armar/nueva");
  await paste(page, SHEET);
  for (const [width, height] of SIZES) {
    await page.setViewportSize({ width, height });
    const size = `${width}×${height}`;
    const fits = () =>
      page.evaluate(
        () => document.documentElement.scrollWidth <= document.documentElement.clientWidth,
      );
    expect(await fits(), size).toBe(true);
    expect(await broken(page), size).toEqual([]);
    await order(page)
      .nth(1)
      .getByRole("button", { name: /^Verso 1/ })
      .click();
    await page.waitForTimeout(DOUBLE_TAP);
    // Con los acordes a mano abiertos, el compás que se toca se sigue viendo.
    await bar(page, 4).click();
    const input = page.getByRole("textbox", { name: "Acordes, compás 4" });
    await expect(input).toBeInViewport({ ratio: 1 });
    await expect(bar(page, 4)).toBeInViewport({ ratio: 1 });
    const [chosen, editor] = [await box(bar(page, 4)), await box(input)];
    expect(chosen.y + chosen.height, size).toBeLessThanOrEqual(editor.y);
    expect(await cut(page), size).toEqual([]);
    await button(page, "Cerrar").click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
  }
});
