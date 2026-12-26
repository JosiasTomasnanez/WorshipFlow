import { createServer, type Server } from "node:http";
import type { Browser, Page } from "@playwright/test";
import { apart, changes } from "./apart";
import { type Band, lead, NOWHERE_ELSE } from "./band";
import { button, DOUBLE_TAP, expect, load, playing, stored, test } from "./help";
import { heard, listen } from "./listen";

let band: Band;
let desk: Server;
test.beforeEach(async ({ page, browser, baseURL }) => {
  band = await lead(page, browser);
  // La misma app, en la dirección donde la muestra el programa de la compu: desde ahí se puede seguir a otro.
  desk = createServer(async ({ url }, response) => {
    const file = await fetch(new URL(url ?? "/", baseURL));
    const sent = [...file.headers].filter(
      ([name]) => !/^(content-(encoding|length)|transfer)/.test(name),
    );
    response.writeHead(file.status, Object.fromEntries(sent));
    response.end(Buffer.from(await file.arrayBuffer()));
  });
  await new Promise<void>((done) => desk.listen(7077, "127.0.0.1", done));
});
test.afterEach(async () => {
  await band.stop();
  desk.closeAllConnections();
  desk.close();
});

/** Otro equipo con la app, que podría dirigir. */
async function second(browser: Browser): Promise<Page> {
  const context = await browser.newContext({
    baseURL: "http://localhost:7077",
    serviceWorkers: "block",
    proxy: { ...NOWHERE_ELSE, bypass: `${NOWHERE_ELSE.bypass},localhost` },
  });
  const page = await context.newPage();
  page.on("pageerror", (error) => {
    throw error;
  });
  await listen(page);
  await page.addInitScript(() => {
    const server = { open: () => 0, addresses: () => "", clock: () => performance.now() };
    Object.assign(globalThis, { bandServer: { ...server, close() {}, send() {}, drop() {} } });
  });
  return page;
}

/** Comparte desde la canción que está en la pantalla. Devuelve por dónde se entra, y con qué código. */
async function share(page: Page) {
  await button(page, /En la cruz/).click();
  await button(page, /^Banda/).click();
  await page.getByRole("switch", { name: "Compartir por el wifi" }).click();
  const address = await page.getByText(/^\d+(\.\d+){3}:\d+$/).textContent();
  const code = await page.getByText(/^\d{4}$/).textContent();
  await button(page, "Cerrar").click();
  return { address: address as string, code: code as string };
}

async function back(page: Page, { address, code }: Awaited<ReturnType<typeof share>>) {
  await button(page, /En la cruz/).click();
  await button(page, /^Banda/).click();
  await page.getByRole("textbox", { name: /^La dirección/ }).fill(address);
  await page.getByRole("textbox", { name: "Su código" }).fill(code);
  await button(page, "Seguir a ese equipo").click();
}

const news = (page: Page) => page.getByRole("status").filter({ hasText: /otro|entrar|canción/ });
const loud = async (page: Page) => Math.max(...Object.values(await heard(page)));

test("si el que dirige se apaga, el de respaldo entra en el compás que viene", async ({
  page,
  browser,
}) => {
  test.setTimeout(Number(process.env.LIMITE ?? 150_000));
  await page.goto("/#pianista");
  await load(page);
  const address = await share(page);
  const other = await second(browser);
  await other.goto("/#pianista");
  await back(other, address);
  await expect(news(other)).toHaveText(/^Listo para entrar/, {
    timeout: 90_000,
  });
  await button(page, /^Coro/).first().click();
  await expect(playing(other)).toContainText("Coro");
  await button(page, /^Empezar/).click();
  await expect(other.getByText(/^Compás 2 de \d+$/)).toBeVisible({ timeout: 20_000 });
  // Se lo ve igual, y no se oye nada.
  expect(await loud(other)).toBeLessThan(0.0001);
  const seen = (await apart(page, other, 6000)).map(({ seen }) => Math.abs(seen));
  expect(Math.max(...seen)).toBeLessThan(100);

  // Se quedó sin batería.
  const beats = await changes(page, 3200);
  const time = async (one: Page) => {
    const [, minutes, seconds] =
      /(\d+):(\d\d)/.exec(await one.locator("header").first().innerText()) ?? [];
    return { at: Date.now(), song: Number(minutes) * 60 + Number(seconds) };
  };
  const before = await time(page);
  band.desk.stop();
  await page.close();
  await expect(news(other)).toContainText("Se cortó con el otro equipo", { timeout: 15_000 });
  await button(other, "Tomar la posta").click();
  await expect.poll(() => loud(other), { timeout: 8000, intervals: [60] }).toBeGreaterThan(0.02);
  await expect(button(other, "Repetir")).toBeVisible();
  // Va por donde iría el otro.
  const after = await time(other);
  expect(Math.abs(after.song - before.song - (after.at - before.at) / 1000)).toBeLessThan(1.6);
  // Y sobre sus compases: la banda que venía tocando no nota nada.
  const bar = (4 * 60_000) / 84;
  const [last] = beats;
  const entered = await changes(other, 6000);
  expect(entered.length).toBeGreaterThan(0);
  const off = entered.map(({ at }) => {
    const bars = (at - (last?.at ?? 0)) / bar;
    return Math.round((bars - Math.round(bars)) * bar);
  });
  console.log(`Cuánto se corrió al tomar la posta, en milisegundos: ${off.join(", ")}`);
  expect(Math.max(...off.map(Math.abs))).toBeLessThan(100);
  // Desde acá dirige este.
  await other.waitForTimeout(DOUBLE_TAP);
  await button(other, "Pausa").click();
  await expect.poll(() => loud(other)).toBeLessThan(0.001);
  await other.context().close();
});

test("toma la posta sin que se corte, y el otro se calla solo si se lo permiten", async ({
  page,
  browser,
}) => {
  test.setTimeout(Number(process.env.LIMITE ?? 150_000));
  const entry = { id: "a", song: "En la cruz", title: "En la cruz", note: "", pass: "wait" };
  const pause = {
    id: "b",
    title: "Oración",
    note: "",
    pass: "wait",
    moment: { what: "pad", key: "D", tempo: 80, beatsPerBar: 4, beatUnit: 4 },
  };
  const setlist = { id: "uno", added: 1, date: "2031-01-05", name: "", entries: [entry, pause] };
  await stored(page, { canciones: [], repertorios: [setlist] });
  await page.goto("/#vivo/uno");
  await load(page);
  const address = await share(page);
  // Se lo copiaron de antes.
  const other = await second(browser);
  await stored(other, { canciones: [], repertorios: [setlist] });
  await other.goto("/#vivo/uno");
  await back(other, address);
  await expect(news(other)).toHaveText(/^Listo para entrar/, { timeout: 90_000 });
  await expect(other.getByText("bajá al otro en la consola")).toBeVisible();
  await button(page, /En la cruz/).click();
  await button(page, /^Banda/).click();
  await page.getByRole("switch", { name: /Respaldo/ }).click();
  await button(page, "Cerrar").click();
  await expect(other.getByText("bajá al otro en la consola")).toHaveCount(0);

  // Va a donde vaya el otro, y acá no se elige nada.
  const go = async (from: RegExp, to: RegExp) => {
    await button(page, from).click();
    await page.getByRole("dialog").getByRole("button", { name: to }).click();
  };
  const title = other.getByRole("heading", { level: 1 });
  await go(/^1 de 2/, /^2 ?Oración/);
  await expect(title).toContainText("Oración");
  await expect(news(other)).toHaveText(/^Listo para entrar/, { timeout: 20_000 });
  await button(other, /^2 de 2/).click();
  await expect(other.getByRole("dialog").getByRole("button", { name: /^1 ?En/ })).toBeDisabled();
  await button(other, "Cerrar").click();
  await go(/^2 de 2/, /^1 ?En la cruz/);
  await expect(title).toContainText("En la cruz");
  await expect(news(other)).toHaveText(/^Listo para entrar/, { timeout: 20_000 });

  await page.waitForTimeout(DOUBLE_TAP);
  await button(page, "Empezar").click();
  await expect(other.getByText(/^Compás 3 de \d+$/)).toBeVisible({ timeout: 20_000 });
  await button(other, "Tomar la posta").click();
  await expect(button(page, /^Seguir/)).toBeVisible({ timeout: 8000 });
  await expect.poll(() => loud(other)).toBeGreaterThan(0.02);
  await expect(button(other, "Repetir")).toBeVisible();
  await other.context().close();
});
