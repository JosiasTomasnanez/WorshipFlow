import { readFile } from "node:fs/promises";
import type { Browser, Page } from "@playwright/test";
import { unzip } from "../src/load/zip";
import { button, card, choose, DOUBLE_TAP, expect, own, rows, saved, test } from "./help";
import { heard, listen } from "./listen";
import { LYRICS, multitrack } from "./multitrack";

/** Otro equipo: no tiene nada de lo que hay en el primero. */
async function another(browser: Browser): Promise<Page> {
  const context = await browser.newContext();
  const page = await context.newPage();
  page.on("pageerror", (error) => {
    throw error;
  });
  return page;
}

/** Arma el archivo y lo guarda, como lo haría una persona. */
async function carry(page: Page) {
  const save = button(page, /^Guardar el archivo/);
  await expect(save).toBeEnabled({ timeout: 30_000 });
  const [file] = await Promise.all([page.waitForEvent("download"), save.click()]);
  await expect(page.getByRole("dialog")).toContainText("Va a aparecer en las descargas");
  await button(page, "Listo").click();
  return { name: file.suggestedFilename(), buffer: await readFile(await file.path()) };
}

const bring = (page: Page, { name, buffer }: { name: string; buffer: Buffer }) =>
  page.getByLabel("Elegir archivos").setInputFiles({ name, mimeType: "application/zip", buffer });

const title = (page: Page) => page.getByRole("textbox", { name: "Nombre de la canción" });
const tracks = async (page: Page) =>
  Object.entries(await saved(page)).filter(([name]) => name.startsWith("cancion-"));
const sizes = async (page: Page) => (await tracks(page)).map(([, size]) => size).sort();
const mix = (page: Page) =>
  page.evaluate(() => localStorage.getItem(`mezcla ${location.hash.split("/")[1]}`));

test("una canción se lleva a otro equipo en un archivo, y queda igual", async ({
  page,
  browser,
}) => {
  await page.goto("/#cargar");
  await choose(page, "Firme");
  await button(page, "Pegar la letra").click();
  await page.getByRole("textbox", { name: "Letra y acordes" }).fill(LYRICS);
  await button(page, "Repartirla en las partes").click();
  await button(page, "Usar así").click();
  await expect(card(page, "Partes")).toContainText("Coro8 compases");
  const quiet = JSON.stringify({ channels: { bass: { level: 0.4, muted: false } } });
  await page.evaluate(
    (mix) => localStorage.setItem(`mezcla ${location.hash.split("/")[1]}`, mix),
    quiet,
  );
  await button(page, "Llevarla a otro equipo").click();
  const file = await carry(page);
  expect(file.name).toBe("Firme (WorshipFlow).zip");

  // Va derecho a la canción, con todo lo que le habían hecho.
  const other = await another(browser);
  await listen(other);
  await other.goto("/#cargar");
  await bring(other, file);
  await expect(title(other)).toHaveValue("Firme", { timeout: 30_000 });
  await expect(card(other, "Partes")).toContainText("Coro8 compases");
  await expect(card(other, "Letra y acordes")).toContainText("Canta fuerte la primera");
  expect(await mix(other)).toBe(quiet);
  expect(await sizes(other)).toEqual(await sizes(page));
  await button(other, "Escuchar con el click").click();
  await expect
    .poll(async () => (await heard(other)).left, { timeout: 20_000 })
    .toBeGreaterThan(0.05);
  await button(other, "Pausa").click();

  // La misma otra vez: no hay nada que copiar ni que preguntar.
  const before = await tracks(other);
  await other.goto("/#cargar");
  await bring(other, file);
  await expect(title(other)).toHaveValue("Firme", { timeout: 10_000 });
  expect(await tracks(other)).toEqual(before);

  // Si acá la cambiaron, se elige con cuál se quedan.
  await title(other).fill("Firme, la nuestra");
  await other.goto("/#cargar");
  await bring(other, file);
  await expect(other.getByRole("heading", { level: 1 })).toHaveText(
    "«Firme» ya está en este equipo",
  );
  await button(other, "Con la de este equipo").click();
  await expect(title(other)).toHaveValue("Firme, la nuestra", { timeout: 10_000 });
  expect(await tracks(other)).toEqual(before);
  await other.goto("/#cargar");
  await bring(other, file);
  await button(other, "Con la que traje").click();
  await expect(title(other)).toHaveValue("Firme", { timeout: 30_000 });
  // Las de antes no quedan ocupando lugar.
  await expect.poll(() => sizes(other), { timeout: 10_000 }).toEqual(await sizes(page));

  // Con un solo byte cambiado no se toma por buena, y la que estaba sigue estando.
  await title(other).fill("Otra vez la nuestra");
  await other.goto("/#cargar");
  const wrong = Buffer.from(file.buffer);
  const at = Math.floor(wrong.length / 2);
  wrong.writeUInt8(wrong.readUInt8(at) ^ 1, at);
  await bring(other, { ...file, buffer: wrong });
  await button(other, "Con la que traje").click();
  await expect(other.getByRole("heading", { level: 1 })).toHaveText("No se pudo cargar", {
    timeout: 30_000,
  });
  await expect(other.getByText("Llegó incompleta o dañada")).toBeVisible();
  await other.goto("/#inicio");
  await expect(other.getByRole("link", { name: /^Otra vez la nuestra/ }).first()).toBeVisible();
  await other.context().close();
});

test("un repertorio se lleva entero, con sus canciones", async ({ page, browser }) => {
  await own(page, "Firme");
  // Una de las canciones la toca la banda de la app: van sus pistas y también los acordes, para seguir cambiándola.
  await page.goto("/#armar/nueva");
  await page
    .getByRole("textbox", { name: "Letra y acordes" })
    .fill("Santo\nTempo: 120\n\nVerso\nD    A\nSube con el viento\nBm   G\nsube sin apuro");
  await button(page, "Seguir").click();
  await button(page, "Armar la canción").click();
  await expect(page.getByRole("link", { name: "Tocar", exact: true })).toBeVisible({
    timeout: 60_000,
  });
  await page.goto("/#inicio");
  await page.getByRole("link", { name: /^Armar un repertorio/ }).click();
  await button(page, "Agregar canciones").click();
  for (const name of [/^En la cruz/, /^Santo/, /^Firme/]) await button(page, name).click();
  await button(page, "Agregar 3 canciones").click();
  await page.getByRole("textbox", { name: "Nombre del repertorio" }).fill("Santa Cena");
  await button(page, "Agregar pad o click").click();
  await page.getByRole("textbox", { name: "Cómo se llama" }).fill("Oración");
  await button(page, "Agregar").click();
  await expect(rows(page)).toHaveCount(4);
  const listed = await rows(page).allInnerTexts();
  await button(page, "Llevarlo a otro equipo").click();
  const file = await carry(page);
  expect(file.name).toMatch(/^Domingo .*, Santa Cena \(WorshipFlow\)\.zip$/);

  const other = await another(browser);
  await other.goto("/#cargar");
  await bring(other, file);
  await expect(rows(other)).toHaveCount(4, { timeout: 30_000 });
  expect(await rows(other).allInnerTexts()).toEqual(listed);
  await other.waitForTimeout(DOUBLE_TAP);
  await other.getByRole("link", { name: "Tocar", exact: true }).click();
  await expect(button(other, "Cargar la canción")).toBeVisible();
  await other.goto("/#inicio");
  await other.getByRole("link", { name: "Ajustar Santo" }).click();
  await other.getByRole("link", { name: "Cambiar acordes, letra o banda" }).click();
  await expect(button(other, /^Verso/)).toContainText("8 compases");
  await other.goto("/#inicio");
  await expect(other.getByRole("link", { name: /^Firme/ }).first()).toBeVisible();
  await other.context().close();
});

test("en la app de Android, lo que mandan desde otra se ofrece para cargar", async ({ page }) => {
  // Lo que hace `Main.java` cuando tocan un ZIP en WhatsApp.
  await page.addInitScript(() => {
    const received = ["Firme.zip"];
    let handed = 0;
    Object.assign(globalThis, {
      send: (name: string, news: string) => {
        received.push(name);
        postMessage(news);
      },
      shell: {
        getItem: (key: string) => localStorage.getItem(key),
        setItem: (key: string, value: string) => localStorage.setItem(key, value),
        removeItem: (key: string) => localStorage.removeItem(key),
        device: () => "Uno de prueba",
        ...{ share() {}, sounding() {}, hold() {} },
        received: () => received.join("\n"),
        hand: () => {
          received.length = 0;
          document.title = `entregado ${++handed}`;
        },
      },
    });
  });
  const send = (name: string, news: string) =>
    page.evaluate(
      ([name, news]) => {
        const shell = globalThis as unknown as { send(name?: string, news?: string): void };
        shell.send(name, news);
      },
      [name, news],
    );
  const load = page.getByText("Cargar", { exact: true });
  // La abrieron desde ahí: va derecho a donde se lo carga.
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Llegó un archivo" })).toBeVisible();
  await expect(page.getByText("Firme.zip")).toBeVisible();
  const asked = page.waitForEvent("filechooser");
  await load.click();
  const chooser = await asked;
  await expect(page).toHaveTitle("entregado 1");
  await chooser.setFiles(await multitrack());
  await expect(page.getByRole("textbox", { name: "Nombre de la canción" })).toHaveValue("Firme", {
    timeout: 60_000,
  });

  // Tocando no se mueve de ahí: queda para después.
  await send("Santo.zip", "received later");
  await page.waitForTimeout(500);
  await expect(page.getByRole("textbox", { name: "Nombre de la canción" })).toBeVisible();
  await page.goto("/#cargar");
  await expect(page.getByText("Santo.zip")).toBeVisible();
  // Y si llega otro mientras mira, se suma.
  await send("Digno.zip", "received");
  await expect(page.getByRole("heading", { name: "Llegaron 2 archivos" })).toBeVisible();
  await page.goto("/#inicio");
  await send("Eterno.zip", "received");
  await expect(page.getByRole("heading", { name: "Llegaron 3 archivos" })).toBeVisible();
});

test("en la app de Android, el archivo lo guarda el celular de a pedazos", async ({ page }) => {
  // Lo que hace `Main.java`: la primera vez cierran sin elegir dónde, y la segunda eligen.
  await page.addInitScript(() => {
    const pieces: string[] = [];
    const answers = ["saving no", "saving yes"];
    Object.assign(globalThis, {
      pieces,
      shell: {
        getItem: (key: string) => localStorage.getItem(key),
        setItem: (key: string, value: string) => localStorage.setItem(key, value),
        removeItem: (key: string) => localStorage.removeItem(key),
        device: () => "Uno de prueba",
        ...{ share() {}, sounding() {}, hold() {}, received: () => "", hand() {} },
        save: (name: string) => {
          document.title = name;
          setTimeout(() => postMessage(answers.shift()), 50);
        },
        write: (piece: string) => pieces.push(piece) > 0,
        saved: (whole: boolean) => whole,
      },
    });
  });
  await page.goto("/#cargar");
  await choose(page, "Firme");
  await button(page, "Llevarla a otro equipo").click();
  await button(page, /^Guardar el archivo/).click();
  await expect(page.getByRole("dialog").getByRole("status")).toContainText("No se guardó");
  await expect(page).toHaveTitle("Firme (WorshipFlow).zip");
  await button(page, /^Guardar el archivo/).click();
  await expect(page.getByRole("dialog").getByRole("status")).toContainText(
    "quedó guardado donde elegiste",
  );
  const pieces = await page.evaluate(() => (globalThis as unknown as { pieces: string[] }).pieces);
  expect(pieces.length).toBeGreaterThan(1);
  const whole = Buffer.concat(pieces.map((piece) => Buffer.from(piece, "base64")));
  const found = await unzip(new Blob([whole]), () => true);
  expect(found.map(({ path }) => path)).toEqual([
    "worshipflow.json",
    ...["Bajo", "Batería", "Click", "Piano"].map((name, at) => `Firme/0${at + 1} ${name}.flac`),
  ]);
});
