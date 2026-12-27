import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Page } from "@playwright/test";
import { box, button, card, DOUBLE_TAP, expect, load, playing, saved, test, unfold } from "./help";
import { heard, listen } from "./listen";
import { LYRICS, multitrack } from "./multitrack";

/** Las pistas de canciones propias que hay en el equipo. */
const tracks = async (page: Page) =>
  Object.keys(await saved(page).catch(() => ({}))).filter((name) => name.startsWith("cancion-"));

test("se carga una canción, se le pone la letra y se toca sin internet", async ({
  page,
  context,
}) => {
  await listen(page);
  await page.goto("/");
  await expect(page.getByText("Ya funciona sin internet")).toBeVisible({ timeout: 30_000 });
  // Ni bien lo dice tiene que ser cierto, sin volver a abrirla y sin contar con la copia común del navegador.
  await (await context.newCDPSession(page)).send("Network.clearBrowserCache");
  await context.setOffline(true);
  await page.getByRole("link", { name: /^Cargar una canción/ }).click();
  await page.getByLabel("Elegir archivos").setInputFiles(await multitrack());

  // Se va sola a revisarla, con lo que encontró.
  const title = page.getByRole("textbox", { name: "Nombre de la canción" });
  await expect(title).toHaveValue("Firme", { timeout: 60_000 });
  await expect(page.getByRole("textbox", { name: "De quién es" })).toHaveValue("Grupo de Prueba");
  const click = card(page, "Click");
  await expect(click).toContainText("120golpes por minuto");
  await expect(card(page, "Tono de la grabación")).toContainText("Dmayor");
  const parts = card(page, "Partes").getByRole("listitem");
  await expect(parts).toHaveText([
    "Parte 14 compases",
    "Parte 28 compases",
    "Parte 38 compases",
    "Parte 44 compases",
  ]);
  expect(await tracks(page)).toHaveLength(4);

  // Se escucha con el click.
  await button(page, "Escuchar con el click").click();
  await expect
    .poll(async () => (await heard(page)).left, { timeout: 20_000 })
    .toBeGreaterThan(0.05);
  await button(page, "Pausa").click();

  // La letra se reparte sola, y con ella los nombres.
  await button(page, "Pegar la letra").click();
  await page.getByRole("textbox", { name: "Letra y acordes" }).fill(LYRICS);
  await button(page, "Repartirla en las partes").click();
  await button(page, "Usar así").click();
  await expect(parts).toHaveText([
    "Intro4 compases",
    "Verso 18 compases",
    "Coro8 compases",
    "Final4 compases",
  ]);
  await expect(card(page, "Letra y acordes")).toContainText("Canta fuerte la primera");
  // Un cambio en el click no la mueve de su lugar en la música.
  await button(page, "Al doble").click();
  await expect(click).toContainText("240");
  await button(page, "A la mitad").click();
  await expect(click).toContainText("120");
  // Aunque se cierre apenas se terminó de escribir, al volver otro día está todo. Un celu primero tapa la app y recién
  // después la cierra: ahí tiene que guardar, sin esperar a que dejen de escribir.
  await title.fill("Firme hasta el final");
  await page.evaluate(() => {
    Object.defineProperty(document, "visibilityState", { value: "hidden" });
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await page.waitForTimeout(250);
  await page.goto("/");
  await page.reload();
  const row = page.getByRole("link", { name: /^Firme hasta el final/ });
  await expect(row).toHaveText(/0:48.*120$/);
  await row.click();
  await load(page);
  await button(page, "Empezar").click();
  await expect(page.getByText("Compás 1 de 4")).toBeVisible({ timeout: 10_000 });
  await button(page, "Coro").click();
  await button(page, /^Saltar ya Coro/).click();
  await expect(playing(page)).toContainText("Coro", { timeout: 6000 });
  await expect(page.getByText("Compás 2 de 8")).toBeVisible({ timeout: 6000 });
  await expect(page.getByText("Canta")).toBeVisible();
  expect((await heard(page)).left).toBeGreaterThan(0.05);
});

test("se corta y se ordena una canción propia, y al borrarla no queda nada", async ({ page }) => {
  await page.goto("/#cargar");
  await page.getByLabel("Elegir archivos").setInputFiles(await multitrack());
  await page.getByRole("link", { name: "Cortar y ordenar" }).click({ timeout: 60_000 });
  await button(page, "Compás 17").click();
  await button(page, /^Cortar acá/).click();
  await button(page, "Nombre").click();
  await page.getByRole("dialog").getByRole("button", { name: "Puente" }).click();
  await button(page, "Orden").click();
  await page
    .getByRole("group", { name: "Partes grabadas" })
    .getByRole("button", { name: "Puente" })
    .click();
  await page.waitForTimeout(DOUBLE_TAP);
  await button(page, "Listo").click();

  // Vuelve a la revisión, con lo que se cortó.
  await expect(card(page, "Partes")).toContainText("Puente4 compases");
  await page.getByRole("link", { name: "Tocar", exact: true }).click();
  const map = page.getByRole("group", { name: "Partes de la canción" }).getByRole("button");
  await expect(map).toHaveText(["Parte 1", "Puente", "Parte 2", "Parte 3", "Puente", "Parte 4"]);

  await button(page, "Volver al inicio").click();
  await page.getByRole("link", { name: "Ajustar Firme" }).click();
  await unfold(button(page, "Borrar la canción"));
  await button(page, "Dejarla").click();
  await unfold(button(page, "Borrar la canción"));
  await button(page, "Borrar").click();
  await expect(page.getByRole("link", { name: /Modo pianista/ })).toBeVisible();
  expect(await tracks(page)).toEqual([]);
});

test("se elige dónde empieza y dónde termina, y la original la oyen solo los músicos", async ({
  page,
}) => {
  await listen(page);
  await page.goto("/#cargar");
  await page.getByLabel("Elegir archivos").setInputFiles(await multitrack({ original: true }));
  // La original suena desde la cuenta, pero la canción empieza donde entra la banda.
  const parts = card(page, "Partes");
  await expect(parts).toContainText("Dura 0:48", { timeout: 60_000 });

  await button(page, "Principio y final").click();
  const sheet = page.getByRole("dialog", { name: "Principio y final" });
  await expect(sheet).toContainText("Empieza en0:02");
  for (let bar = 0; bar < 4; bar++) await button(page, "Empezar un compás después").click();
  await expect(sheet).toContainText("Empieza en0:10");
  // La otra punta, con el dedo: cuatro de los veinticinco compases para atrás.
  const strip = sheet.locator(".cursor-ew-resize > div");
  const { x, y, width, height } = await box(strip);
  await page.mouse.move(x + width + 6, y + height / 2);
  await page.mouse.down();
  await page.mouse.move(x + width + 6 - (4 * width) / 25, y + height / 2, { steps: 4 });
  await expect(sheet).toContainText("Termina en0:42");
  await page.mouse.up();
  await expect(sheet.getByRole("status")).toHaveText("Dura 0:32. Queda afuera: Parte 1, Parte 4.");
  // Se la oye llegar, y se va sola en cinco segundos: lo que seguía grabado no aparece.
  await button(page, "De a poco").click();
  await button(page, "Escuchar cómo termina").click();
  await expect.poll(async () => (await heard(page)).left, { timeout: 20_000 }).toBeGreaterThan(0.1);
  await expect(button(page, "Escuchar cómo termina")).toBeVisible({ timeout: 12_000 });
  await button(page, "Listo").click();
  await expect(parts.getByRole("listitem")).toHaveText(["Parte 28 compases", "Parte 38 compases"]);
  await page.reload();
  await expect(parts).toContainText("Dura 0:32");

  await page.getByRole("link", { name: "Tocar", exact: true }).click();
  await load(page);
  await button(page, "Empezar").click();
  await expect(playing(page)).toContainText("Parte 2");
  await expect(page.getByText("Compás 1 de 8")).toBeVisible({ timeout: 10_000 });
  await button(page, "Mezcla").click();
  await button(page, "Click a la izquierda, banda a la derecha").click();
  await expect.poll(async () => (await heard(page)).right).toBeGreaterThan(0.1);
  await button(page, "Oír Original").click();
  await expect.poll(async () => (await heard(page)).right).toBeLessThan(0.01);
  expect((await heard(page)).left).toBeGreaterThan(0.4);
  await button(page, /^Solo: Original/).click();
  await expect.poll(async () => (await heard(page)).right).toBeGreaterThan(0.1);
});

test("lo que no sirve se dice, y no queda guardado a medias", async ({ page }) => {
  await page.goto("/#cargar");
  const files = page.getByLabel("Elegir archivos");
  const text = { name: "Letra.txt", mimeType: "text/plain", buffer: Buffer.from("Santo, santo") };
  await files.setInputFiles(text);
  await expect(page.getByRole("heading", { name: "No se pudo cargar" })).toBeVisible();
  await button(page, "Elegir otra vez").click();
  // A una descarga que se cortó le falta el final, que es donde está la lista de lo que trae.
  const whole = await multitrack();
  await files.setInputFiles({ ...whole, buffer: whole.buffer.subarray(0, 5_000_000) });
  await expect(page.getByRole("heading", { name: "No se pudo cargar" })).toBeVisible();
  expect(await tracks(page)).toEqual([]);
});

test("una carga cancelada, o cortada al cerrar la app, no deja nada ocupando lugar", async ({
  page,
}) => {
  // Mirar qué es cada pista lleva un instante. Para poder cancelar justo ahí, la primera queda sin contestar.
  await page.addInitScript(() => {
    const { postMessage } = Worker.prototype;
    Worker.prototype.postMessage = function (message, ...more) {
      if (message.type !== "probe" || document.title === "mirando")
        return Reflect.apply(postMessage, this, [message, ...more]);
      document.title = "mirando";
    };
  });
  await page.goto("/#cargar");
  const files = page.getByLabel("Elegir archivos");
  await files.setInputFiles(await multitrack());
  await expect(page).toHaveTitle("mirando", { timeout: 20_000 });
  await button(page, "Cancelar").click();
  // Se puede elegir otra en el momento, aunque todavía esté limpiando.
  await files.setInputFiles(await multitrack());
  await expect(page.getByText(/^Preparando/)).toBeVisible({ timeout: 20_000 });
  await button(page, "Cancelar").click();
  await files.setInputFiles(await multitrack());
  await expect(page.getByRole("heading", { name: "Click" })).toBeVisible({ timeout: 60_000 });
  expect(await tracks(page)).toHaveLength(4);

  await page.goto("/#cargar");
  await files.setInputFiles(await multitrack());
  await expect.poll(async () => (await tracks(page)).length).toBeGreaterThan(4);
  await page.reload();
  await page.getByRole("link", { name: "Inicio" }).click();
  await expect.poll(async () => (await tracks(page)).length, { timeout: 10_000 }).toBe(4);
});

test("si no entra, lo dice antes de empezar", async ({ page }) => {
  await page.addInitScript(() => {
    navigator.storage.estimate = async () => ({ quota: 500_000, usage: 0 });
  });
  await page.goto("/#cargar");
  await page.getByLabel("Elegir archivos").setInputFiles(await multitrack());
  await expect(page.getByText(/^No entra en este equipo/)).toBeVisible({ timeout: 20_000 });
  expect(await tracks(page)).toEqual([]);
});

test("de una carpeta con muchos ZIP trae de a uno los que faltan, y dice qué pasó con cada uno", async ({
  page,
}) => {
  // Juntos pesan demasiado para pasárselos al navegador de otra forma que en archivos. Sin tildes: según el
  // idioma del equipo donde corre la prueba, el navegador no los encuentra.
  const folder = await mkdtemp(join(tmpdir(), "canciones-"));
  const { buffer } = await multitrack();
  const zip = async (name: string, content = buffer) => {
    const path = join(folder, `${name} - Grupo de Prueba - D - 120bpm.zip`);
    await writeFile(path, content);
    return path;
  };
  const [first, second, third] = [await zip("Bendito"), await zip("Digno"), await zip("Santo")];
  const cut = await zip("Cortada", buffer.subarray(0, 5_000_000));
  await page.goto("/#cargar");
  const files = page.getByLabel("Elegir archivos");
  await files.setInputFiles([first, second]);
  await expect(page.getByText("Canción 1 de 2")).toBeVisible({ timeout: 20_000 });
  await expect(page.getByText("Canción 2 de 2")).toBeVisible({ timeout: 60_000 });
  const title = page.getByRole("heading", { level: 1 });
  await expect(title).toHaveText("Se cargaron 2 canciones", { timeout: 60_000 });
  expect(await tracks(page)).toHaveLength(8);

  // Al otro día en la carpeta hay una más, y otra que se subió mal.
  await button(page, "Cargar otra").click();
  await files.setInputFiles([first, second, third, cut]);
  await expect(page.getByText("Canción 1 de 2")).toBeVisible({ timeout: 20_000 });
  await expect(title).toHaveText("Se cargó una canción", { timeout: 60_000 });
  await expect(page.getByText("Otras 2 ya estaban en este equipo.")).toBeVisible();
  await expect(page.getByRole("listitem").filter({ hasText: "Cortada" })).toContainText(
    "Está incompleto",
  );
  expect(await tracks(page)).toHaveLength(12);

  await button(page, "Cargar otra").click();
  await files.setInputFiles([first, second, third]);
  await expect(title).toHaveText("No hay canciones nuevas");
  expect(await tracks(page)).toHaveLength(12);
  await rm(folder, { recursive: true });
});
