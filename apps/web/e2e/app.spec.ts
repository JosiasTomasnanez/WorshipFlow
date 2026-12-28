import type { Locator, Page } from "@playwright/test";
import { toInt16, wave } from "../src/voice/own";
import { box, button, choose, DOUBLE_TAP, expect, load, playing, saved, test } from "./help";
import { heard, listen, loudest } from "./listen";
import { bare, broken, cut, lyrics, SIZES } from "./looks";
import { RATE } from "./multitrack";
import { publish } from "./publish";

/** Los hilos que leen las pistas. Un Chrome viejo pone en la misma lista al que las hace sonar. */
const readers = async (page: Page) => {
  const found = [];
  for (const worker of page.workers())
    if (await worker.evaluate(() => "importScripts" in globalThis)) found.push(worker);
  return found;
};

test("sin compartir memoria, como adentro de otra app, tampoco hay cortes", async ({ page }) => {
  await page.route("/", async (route) => {
    const response = await route.fetch();
    const headers = response.headers();
    delete headers["cross-origin-embedder-policy"];
    await route.fulfill({ response, headers });
  });
  await page.goto("/#prueba");
  await button(page, "Empezar la prueba").click();
  await page.getByText("Ver todas las mediciones").click({ timeout: 90_000 });
  const report = page.locator("pre");
  await expect(report).toContainText("16 pistas: 12 s, 0 cortes");
  await expect(report).toContainText("Con 10 saltos: 9 s, 0 cortes");
  await expect(report).toContainText("Reinicios: 0. Pistas con error: 0");
  await expect(report).toContainText("Memoria compartida: no");
});

test("la prueba del equipo llega hasta el resultado sin cortes", async ({ page }) => {
  await listen(page);
  await page.goto("/#prueba");
  await button(page, "Empezar la prueba").click();
  await expect(page.getByText("Armando una canción de ejemplo")).toBeVisible();
  await expect(page.getByText("Tocando 16 pistas a la vez")).toBeVisible({ timeout: 60_000 });
  await expect(page.getByText("Salto 10 de 10")).toBeVisible({ timeout: 60_000 });
  const report = page.locator("pre");
  await page.getByText("Ver todas las mediciones").click({ timeout: 30_000 });
  await expect(report).toContainText("16 pistas: 12 s, 0 cortes");
  await expect(report).toContainText("Con 10 saltos");
  await expect(report).toContainText("Reinicios: 0. Pistas con error: 0");

  // De oído: primero suena el click de un lado y después el piano del otro.
  const sides = async () => {
    await page.waitForTimeout(1500);
    const { left, right } = await heard(page);
    return [left > 0.02, right > 0.02];
  };
  await button(page, "Probar izquierda y derecha").click();
  expect(await sides()).toEqual([true, false]);
  await button(page, "Izquierda").click();
  expect(await sides()).toEqual([false, true]);
  await button(page, "Derecha").click();
  await expect(
    page.getByRole("heading", { name: "Izquierda y derecha salen separadas" }),
  ).toBeVisible();
});

test("el modo pianista funciona entero sin internet", async ({ page, context }) => {
  await listen(page);
  await page.goto("/");
  // Queda guardada apenas se abre por primera vez, y lo dice.
  await expect(page.getByText("Ya funciona sin internet")).toBeVisible({ timeout: 30_000 });
  await context.setOffline(true);
  await page.reload();
  expect(await page.evaluate(() => crossOriginIsolated)).toBe(true);
  await expect(page.getByText("Ya funciona sin internet")).toBeVisible();

  await page.getByRole("link", { name: /Modo pianista/ }).click();
  await load(page);
  await button(page, "Empezar").click();
  // Dura un solo golpe: se mira en cada cuadro, para no perdérselo.
  await page.waitForFunction(() => document.body.textContent?.includes("Entra en 1"));
  await expect(page.getByText("Compás 1 de 4")).toBeVisible();
  await expect.poll(async () => (await heard(page)).left).toBeGreaterThan(0.05);

  // Un toque espera a que termine la parte. «Saltar ya» va en el próximo compás.
  await button(page, "Verso 2").click();
  await button(page, /^Saltar ya Verso 2/).click();
  await expect(playing(page)).toContainText("Verso 2", { timeout: 6000 });
  await expect(page.getByText("Sobre una cruz")).toBeVisible();

  // La banda se va de a poco, y vuelve con el mismo botón.
  await button(page, "Bajar la banda").click();
  await button(page, "Subir la banda").click();
  // En pausa no se pierde el lugar.
  await button(page, "Pausa").click();
  await page.waitForTimeout(DOUBLE_TAP);
  await button(page, /^Seguir desde el compás/).click();
  await expect(playing(page)).toContainText("Verso 2");
  await page.waitForTimeout(DOUBLE_TAP);

  // Rescate: queda solo el pad, y se vuelve a entrar por donde haga falta.
  await button(page, "Solo pad").click();
  await expect(page.getByText("Suena solo el pad")).toBeVisible();
  const screen = page.viewportSize() ?? { width: 412, height: 839 };
  for (const [width, height] of SIZES) {
    await page.setViewportSize({ width, height });
    // Ese aviso va al lado del nombre de la parte, y no le tiene que sacar lugar.
    await expect.poll(() => cut(page)).toEqual([]);
  }
  await page.setViewportSize(screen);
  await page.waitForTimeout(3000);
  expect((await heard(page)).left).toBeGreaterThan(0.005);
  await button(page, "Coro").first().click();
  await expect(page.getByText(/^Entra en/)).toBeVisible();
  await expect(page.getByText("Compás 1 de 8")).toBeVisible({ timeout: 6000 });
  // Aunque se elija enseguida, con la banda todavía apagándose, se vuelve contando.
  await button(page, "Solo pad").click();
  await button(page, "Verso 1").click();
  await expect(page.getByText(/^Entra en/)).toBeVisible();
  await expect(playing(page)).toContainText("Verso 1");

  // Se va apagando de a poco. Con un doble toque, el segundo cae en «Parar ya» y no tiene que cortar.
  await expect(button(page, "Terminar")).toBeEnabled({ timeout: 6000 });
  const { x, y, width, height } = await box(button(page, "Terminar"));
  const middle = [x + width / 2, y + height / 2] as const;
  await page.mouse.click(...middle);
  await page.waitForTimeout(250);
  await page.mouse.click(...middle);
  await page.waitForTimeout(1000);
  await expect(button(page, "Seguir tocando")).toBeVisible();
  await expect(button(page, /^Empezar/)).toBeVisible({ timeout: 15_000 });
});

test("si se corta la primera descarga, se termina de guardar sola", async ({ page, context }) => {
  // Solo la pide el que guarda la app: la pantalla no la necesita.
  await context.route("**/agpl.txt*", (route) => route.abort(), { times: 1 });
  await page.goto("/");
  await expect(page.getByText("Falta guardarla")).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText("Ya funciona sin internet")).toBeVisible({ timeout: 30_000 });
});

test.describe("lo guardado para usar sin internet", () => {
  test.skip(Boolean(process.env.E2E_URL), "Publica su propia copia");
  const NEW = "Otra versión";

  test("se renueva recién cuando se cierra la app", async ({ page, context }, info) => {
    const app = await publish(info.outputPath("app"));
    await page.goto(app.url);
    await expect(page.getByText("Ya funciona sin internet")).toBeVisible({ timeout: 30_000 });
    app.renew(NEW);
    // El navegador busca si hay otra cada vez que se abre.
    await page.reload();
    const waiting = () =>
      page.evaluate(async () => (await navigator.serviceWorker.getRegistration())?.waiting?.state);
    await expect.poll(waiting, { timeout: 30_000 }).toBe("installed");
    await page.reload();
    await expect(page).toHaveTitle("WorshipFlow");

    await page.close();
    const next = await context.newPage();
    await expect(async () => {
      await next.goto("about:blank");
      await next.goto(app.url);
      await expect(next).toHaveTitle(NEW, { timeout: 1000 });
    }).toPass();
    await app.stop();
    await next.reload();
    await expect(next).toHaveTitle(NEW);
    await expect(next.getByRole("link", { name: /Modo pianista/ })).toBeVisible();
  });

  test("si se pierde una parte, se completa solo", async ({ page, context }, info) => {
    page.removeAllListeners("console");
    const app = await publish(info.outputPath("app"));
    /** Cuánto hay de lo que hace falta para tocar. Lo que pesa mucho se guarda más tarde, sin apuro. */
    const saved = () =>
      page.evaluate(async () => {
        const [version = ""] = await caches.keys();
        const files = await (await caches.open(version)).keys();
        return files.filter(({ url }) => !url.endsWith(".bin")).length;
      });
    const lose = async (part: string) => {
      await page.evaluate(async (part) => {
        const [version = ""] = await caches.keys();
        const cache = await caches.open(version);
        for (const one of await cache.keys()) if (one.url.includes(part)) await cache.delete(one);
      }, part);
      // Tampoco está en la copia común del navegador.
      await (await context.newCDPSession(page)).send("Network.clearBrowserCache");
    };
    await page.goto(app.url);
    await expect(page.getByText("Ya funciona sin internet")).toBeVisible({ timeout: 30_000 });
    const all = await saved();
    await lose("/assets/media");
    expect(await saved()).toBeLessThan(all);
    await page.reload();
    await expect.poll(saved, { timeout: 30_000 }).toBe(all);

    // Peor: falta el código, y como se publicó otra versión, ya no está en internet.
    await lose("/assets/index");
    app.renew(NEW);
    // Al recargar, un navegador viejo lo saca de la memoria de esa ventana.
    await page.close();
    const next = await context.newPage();
    await next.goto(app.url);
    await expect(next.getByText("Falta bajar una parte de la app")).toBeVisible();
    await button(next, "Probar de nuevo").click();
    await expect(next).toHaveTitle(NEW);
    await expect(next.getByText("Ya funciona sin internet")).toBeVisible({ timeout: 30_000 });
    await app.stop();
  });
});

test("manda el click a la izquierda y la banda a la derecha", async ({ page }) => {
  await listen(page);
  await page.goto("/#pianista");
  await load(page);
  await button(page, "Mezcla").click();
  await button(page, "Click a la izquierda, banda a la derecha").click();
  const click = page.getByRole("slider", { name: "Click", exact: true });
  await click.press("Home");
  await button(page, "Empezar").click();
  await expect(page.getByText("Compás 2 de 4")).toBeVisible({ timeout: 10_000 });

  // Con el click en cero, a la izquierda no tiene que quedar nada.
  const band = await heard(page);
  expect(band.right).toBeGreaterThan(0.05);
  expect(band.left).toBeLessThan(0.0001);

  await click.press("End");
  await expect.poll(async () => (await heard(page)).left).toBeGreaterThan(0.05);
  // Con el click solo, la que se calla es la banda.
  await button(page, "Click solo").click();
  await expect.poll(async () => (await heard(page)).right).toBeLessThan(0.0001);
});

test("un momento espontáneo: se va la banda, y vuelve con la parte que sigue", async ({ page }) => {
  await listen(page);
  await page.goto("/#pianista");
  await load(page);
  // Así la derecha es la banda sola.
  await button(page, "Mezcla").click();
  await button(page, "Click a la izquierda, banda a la derecha").click();
  await button(page, "Silenciar Pad").click();
  await button(page, "Pads").click();
  await button(page, "Empezar").click();
  await expect(page.getByText("Compás 1 de 4")).toBeVisible({ timeout: 10_000 });

  await button(page, /^Espontáneo/).click();
  await expect(button(page, "Repitiendo")).toBeVisible();
  await expect(button(page, "Pad en D")).toHaveAttribute("aria-pressed", "true");
  const band = async () => (await heard(page)).right;
  await expect.poll(band, { timeout: 10_000 }).toBeLessThan(0.0001);
  expect((await heard(page)).left).toBeGreaterThan(0.05);

  await button(page, /^Volver con la banda/).click();
  await expect(button(page, "Repetir")).toBeVisible();
  // No vuelve en el medio: entra justo con lo que sigue, y ahí se va el pad.
  await expect(page.getByText("Compás 4 de 4")).toBeVisible({ timeout: 15_000 });
  expect(await band()).toBeLessThan(0.0001);
  await expect(playing(page)).toContainText("Verso 1", { timeout: 6000 });
  await expect.poll(band).toBeGreaterThan(0.05);
  await expect(button(page, /^Espontáneo/)).toBeVisible();
  await expect(button(page, "Pad en D")).toHaveAttribute("aria-pressed", "false");
});

test("el sonido del pad: se elige mientras suena, y esa canción se lo acuerda", async ({
  page,
}) => {
  await listen(page);
  await page.goto("/#pianista");
  await load(page);
  await button(page, "Pads").click();
  await button(page, "Pad en D").click();
  const pad = async () => (await heard(page)).left;
  await expect.poll(pad, { timeout: 10_000 }).toBeGreaterThan(0.02);

  // Con el dedo: el toque que abre los sonidos no los cierra.
  await button(page, "Sonido del pad: Cálido").tap();
  await page.waitForTimeout(DOUBLE_TAP);
  const sounds = page.getByRole("group", { name: "Sonido del pad" });
  await sounds.getByRole("button", { name: /^Cuerdas/ }).click();
  await expect(sounds.getByRole("button", { name: /^Cuerdas/ })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  // El de antes se va recién cuando el nuevo ya suena: nunca queda un hueco.
  for (let look = 0; look < 12; look++) {
    expect(await pad()).toBeGreaterThan(0.01);
    await page.waitForTimeout(250);
  }
  await button(page, "Listo").click();
  await expect(button(page, "Sonido del pad: Cuerdas")).toBeVisible();
  await expect(button(page, "Pad en D")).toHaveAttribute("aria-pressed", "true");

  await page.reload();
  await load(page);
  await button(page, "Pads").click();
  await expect(button(page, "Sonido del pad: Cuerdas")).toBeVisible();
});

test("el click a gusto: cómo suena, cuánto cuenta y su volumen", async ({ page }) => {
  await listen(page);
  await page.goto("/#pianista");
  await load(page);
  await button(page, "En la cruz").click();
  // Con todo parado, se lo oye al elegirlo.
  expect((await heard(page)).left).toBe(0);
  await button(page, "Madera").click();
  await expect.poll(async () => (await heard(page)).left).toBeGreaterThan(0.05);
  await button(page, "2 compases").click();
  await button(page, "Cerrar").click();

  // Al volver otro día sigue igual.
  await page.reload();
  await load(page);
  await button(page, "Empezar").click();
  await expect(page.getByText(/^Entra en [5-8]$/)).toBeVisible();
  // En un celu se abre tocando las luces, y se cierra solo.
  await button(page, "Volumen del click").click();
  await button(page, "Click más bajo").click();
  await button(page, "Click más bajo").click();
  await expect(page.getByRole("group", { name: "Volumen del click" })).toContainText("65");
  await expect(button(page, "Click más bajo")).toBeHidden({ timeout: 6000 });
  await button(page, "Mezcla").click();
  const click = page.getByRole("slider", { name: "Click", exact: true });
  await expect(click).toHaveAttribute("aria-valuenow", "65");
});

/** Un golpe de `pitch` hertz después de un rato en silencio, como lo grabaría un celular. */
const tap = (name: string, pitch: number) => {
  const samples = Float32Array.from({ length: RATE }, (_, n) =>
    n < RATE / 3
      ? 0
      : 0.2 * Math.exp((RATE / 3 - n) / 3000) * Math.sin((2 * Math.PI * pitch * n) / RATE),
  );
  return { name, mimeType: "audio/wav", buffer: Buffer.from(wave(toInt16(samples), RATE)) };
};

test("un click propio: se elige un archivo, se lo oye, y otro día sigue estando", async ({
  page,
}) => {
  await listen(page);
  await page.goto("/#pianista");
  await load(page);
  await button(page, "En la cruz").click();
  const sounds = page.getByRole("group", { name: "Sonido del click" });
  await expect(sounds.getByRole("button")).toHaveCount(12);
  const own = page.getByLabel("Uno propio");
  // Lo que no sirve se dice, y no cambia nada.
  await own.setInputFiles({
    name: "nota.txt",
    mimeType: "text/plain",
    buffer: Buffer.from("hola"),
  });
  await expect(page.getByRole("alert")).toContainText("no es un sonido");
  await expect(button(page, "Bip")).toHaveAttribute("aria-pressed", "true");

  // Se oye apenas se lo elige. El primero del compás es el mismo, más agudo.
  const TAPS = { propio: 700, bip: 1174.7, otro: 2000 };
  await own.setInputFiles(tap("Tapa.wav", TAPS.propio));
  await expect.poll(() => loudest(page, TAPS), { intervals: [30] }).toBe("propio");
  await expect(button(page, "Uno propio")).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByText("Tapa", { exact: true })).toBeVisible();
  await expect(page.getByText("El mismo, más agudo")).toBeVisible();
  await expect(page.getByRole("alert")).toBeHidden();
  await page.getByLabel("Elegir otro para el primero").setInputFiles(tap("Vaso.wav", TAPS.otro));
  await expect.poll(() => loudest(page, TAPS), { intervals: [30] }).toBe("otro");
  await expect(page.getByText("Vaso", { exact: true })).toBeVisible();
  await button(page, "Cerrar").click();

  await page.waitForTimeout(3000);
  await page.reload();
  await load(page);
  await button(page, "Empezar").click();
  await expect.poll(() => loudest(page, TAPS), { intervals: [30] }).toBe("otro");
  await expect.poll(() => loudest(page, TAPS), { intervals: [30] }).toBe("propio");

  // Sin él vuelve el de siempre, también sonando.
  await button(page, "En la cruz").click();
  await button(page, "Sacar el sonido propio").click();
  await expect(button(page, "Bip")).toHaveAttribute("aria-pressed", "true");
  await expect(own).toBeAttached();
  await expect(page.getByText("Tapa", { exact: true })).toBeHidden();
});

test("se arma otro orden, queda guardado y va pasando solo", async ({ page }) => {
  await listen(page);
  await page.goto("/#pianista");
  await load(page);
  await button(page, "Orden").click();

  // El final, después de la intro. No tiene sentido para cantar, pero dura solo dos compases.
  const order = page.getByRole("group", { name: "Así va a ir" }).getByRole("button");
  const recording = page.getByRole("group", { name: "Partes grabadas" });
  await recording.getByRole("button", { name: "Final" }).click();
  await order.filter({ hasText: "Interludio" }).click();
  await button(page, "Quitar").click();
  await button(page, "Una vez más").click();
  await button(page, "Deshacer").click();
  const form = ["Intro", "Final", "Verso 1", "Coro", "Verso 2", "Coro", "Coro", "Final"];
  await expect(order).toHaveText(form);
  await button(page, "Listo").click();

  // Al volver otro día sigue igual.
  await page.reload();
  await load(page);
  const map = page.getByRole("group", { name: "Partes de la canción" }).getByRole("button");
  await expect(map).toHaveText(form);

  await map.nth(1).click();
  await button(page, "Empezar desde Final").click();
  await expect(playing(page)).toContainText("Final");
  await expect(page.getByText("Compás 2 de 2")).toBeVisible({ timeout: 10_000 });
  // Sin tocar nada sigue con el verso, que en la grabación está en otro lado.
  await expect(playing(page)).toContainText("Verso 1", { timeout: 6000 });
  await expect(page.getByText("Compás 2 de 8")).toBeVisible({ timeout: 6000 });
  expect((await heard(page)).left).toBeGreaterThan(0.05);
});

test("las partes sin final esperan, y el pad que va solo se prende y se apaga", async ({
  page,
}) => {
  await listen(page);
  await page.goto("/#pianista");
  await load(page);
  await button(page, "Orden").click();
  const order = page.getByRole("group", { name: "Así va a ir" }).getByRole("button");
  await button(page, "Click").click();
  await order.filter({ hasText: "Verso 1" }).click();
  await button(page, "Pad").click();
  await order.filter({ hasText: "Final" }).click();
  await button(page, "Click y pad").click();
  await button(page, "Listo").click();
  await expect(button(page, "Empezar")).toBeVisible({ timeout: 30_000 });

  // Al volver otro día sigue igual.
  await page.reload();
  await load(page);
  const map = page.getByRole("group", { name: "Partes de la canción" });
  const form = ["Intro", "Click", "Verso 1", "Pad", "Coro", "Interludio", "Verso 2", "Coro"];
  await expect(map.getByRole("button")).toHaveText([...form, "Coro", "Final", "Click y pad"]);
  await button(page, "Mezcla").click();
  await button(page, "Click a la izquierda, banda a la derecha").click();
  await button(page, "Letra").click();

  const sides = async () => {
    const { left, right } = await heard(page);
    return { click: left > 0.02, music: right > 0.02 };
  };
  await map.getByRole("button", { name: "Click", exact: true }).click();
  await button(page, "Empezar desde Click").click();
  await expect(playing(page)).toContainText("Click");
  await expect.poll(sides).toEqual({ click: true, music: false });
  // Lo que explica cómo seguir se lee entero en cualquier pantalla.
  const { width, height } = page.viewportSize() ?? { width: 412, height: 839 };
  for (const [width, height] of SIZES) {
    await page.setViewportSize({ width, height });
    for (const text of ["Suena el click", "Hasta que toques «Siguiente ya».", "Sin final"]) {
      await expect(page.getByText(text)).toBeInViewport({ ratio: 1 });
    }
    expect(await cut(page)).toEqual([]);
  }
  await page.setViewportSize({ width, height });
  // Dura cuatro compases y vuelve a empezar: después de cinco sigue ahí.
  await page.waitForTimeout(14_500);
  await expect(playing(page)).toContainText("Click");
  expect(await sides()).toEqual({ click: true, music: false });
  await button(page, "Siguiente ya Verso 1").click();
  await expect(playing(page)).toContainText("Verso 1", { timeout: 6000 });
  await expect.poll(sides).toEqual({ click: true, music: true });

  await map.getByRole("button", { name: "Pad", exact: true }).click();
  await button(page, /^Saltar ya Pad/).click();
  const pad = page.getByText("Suena el pad", { exact: true });
  await expect(pad).toBeVisible({ timeout: 6000 });
  await expect.poll(sides, { timeout: 10_000 }).toEqual({ click: false, music: true });
  await button(page, /^Pads/).click();
  await expect(button(page, "Pad en D")).toHaveAttribute("aria-pressed", "true");
  await page.waitForTimeout(DOUBLE_TAP);
  // Sin click no hay de dónde agarrarse: para entrar todos juntos, cuenta antes. Y el pad se va solo.
  await button(page, "Siguiente ya Coro").click();
  await expect(page.getByText(/^Entra en [1-4]$/)).toBeVisible();
  await expect(button(page, "Pad en D")).toHaveAttribute("aria-pressed", "false");
  await expect(page.getByText("Compás 1 de 8")).toBeVisible({ timeout: 6000 });

  // La última no pasa a ninguna: se termina de a poco.
  await map.getByRole("button", { name: "Click y pad" }).click();
  await button(page, /^Saltar ya Click y pad/).click();
  await button(page, "Letra").click();
  await expect(page.getByText("Suenan el click y el pad")).toBeVisible({ timeout: 6000 });
  await page.waitForTimeout(DOUBLE_TAP);
  await button(page, "Terminar de a poco").click();
  await expect(button(page, "Empezar")).toBeVisible({ timeout: 15_000 });
  await expect.poll(sides).toEqual({ click: false, music: false });
});

test("cada parte puede ir del color que elijan", async ({ page }) => {
  await page.goto("/#pianista");
  await load(page);
  await button(page, "Orden").click();
  await button(page, "Partes").click();
  await button(page, "Compás 13").click();
  await button(page, "Nombre").click();
  const sheet = page.getByRole("dialog", { name: "Nombre y color" });
  // Empieza en el suyo de siempre.
  await expect(sheet.getByRole("button", { name: "Naranja" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await sheet.getByRole("button", { name: "Rosa" }).click();
  await expect(sheet.getByRole("button", { name: "Naranja" })).toHaveAttribute(
    "aria-pressed",
    "false",
  );
  await sheet.getByRole("button", { name: "Listo" }).click();

  // Los tres coros van del mismo, y nada más.
  const parts = page.getByRole("group", { name: "Partes grabadas" });
  await expect(parts.locator('[data-tone="pink"]')).toHaveText(["Coro", "Coro", "Coro"]);
  await page.waitForTimeout(DOUBLE_TAP);
  await button(page, "Listo").click();
  const map = page.getByRole("group", { name: "Partes de la canción" });
  await expect(map.locator('[data-tone="pink"]')).toHaveCount(3);
  await page.reload();
  await expect(map.locator('[data-tone="pink"]')).toHaveCount(3);

  // Tocando, la pantalla entera toma ese color.
  await load(page);
  await button(page, "Empezar").click();
  await expect(page.getByText("Compás 1 de 4")).toBeVisible({ timeout: 10_000 });
  await button(page, "Coro").first().click();
  await button(page, /^Saltar ya Coro/).click();
  await expect(playing(page)).toContainText("Coro", { timeout: 6000 });
  await expect(page.getByRole("main")).toHaveAttribute("data-tone", "pink");
});

test("se corta una parte a mano y al tocar se puede ir ahí", async ({ page }) => {
  await listen(page);
  await page.goto("/#pianista");
  await load(page);
  await button(page, "Orden").click();
  await button(page, "Partes").click();
  await button(page, "Compás 17").click();
  await button(page, /^Cortar acá/).click();
  await button(page, "Nombre").click();
  // Con el teclado abierto queda poco alto: se sigue viendo lo que se escribe.
  const field = page.getByRole("textbox", { name: "Otro nombre" });
  const { width, height } = page.viewportSize() ?? { width: 412, height: 839 };
  await field.click();
  await page.setViewportSize({ width, height: 480 });
  await expect(field).toBeInViewport({ ratio: 1 });
  await page.setViewportSize({ width, height });
  await page.getByRole("dialog").getByRole("button", { name: "Puente" }).click();
  await button(page, "Entra antes").click();
  const parts = page.getByRole("group", { name: "Partes grabadas" }).getByRole("button");
  const cut = ["Intro", "Verso 1", "Coro", "Puente", "Interludio", "Verso 2", "Coro", "Coro"];
  await expect(parts).toHaveText([...cut, "Final"]);

  // Antes de guardarlo se puede escuchar.
  await button(page, "Escuchar").click();
  await expect.poll(async () => (await heard(page)).left).toBeGreaterThan(0.05);
  await button(page, "Parar").click();

  // Aunque se cierre la app sin guardar, lo armado sigue ahí.
  await page.reload();
  await load(page);
  await button(page, "Orden").click();
  await button(page, "Partes").click();
  await expect(parts).toHaveText([...cut, "Final"]);

  // Irse sin querer tampoco lo pierde.
  await button(page, "Salir").click();
  await button(page, "Seguir armando").click();
  await page.waitForTimeout(DOUBLE_TAP);
  await button(page, "Listo").click();

  await expect(button(page, "Empezar")).toBeVisible({ timeout: 30_000 });
  await page.waitForTimeout(DOUBLE_TAP);
  await button(page, "Empezar").click();
  await expect(page.getByText("Compás 1 de 4")).toBeVisible({ timeout: 10_000 });
  await button(page, "Puente").click();
  await button(page, /^Saltar ya Puente/).click();
  await expect(playing(page)).toContainText("Puente", { timeout: 6000 });
  await expect(page.getByText("Compás 2 de 4")).toBeVisible({ timeout: 6000 });
  // La letra también se cortó: queda solo la segunda mitad del coro.
  await expect(page.getByText("Jesús,")).toBeVisible();
  await expect(page.getByText("primero")).toHaveCount(0);
});

test("una pista rota avisa sin cortar la música, y se arregla sola", async ({ page }) => {
  await page.goto("/#pianista");
  await load(page);
  const whole = await saved(page);
  expect(Object.keys(whole)).toHaveLength(16);
  await button(page, "Volver al inicio").click();

  // A una le falta la mitad, como si se hubiera apagado el equipo. A otra se le borró un pedacito.
  await page.waitForTimeout(500);
  await page.evaluate(async (names) => {
    const folder = await (await navigator.storage.getDirectory()).getDirectoryHandle("pistas");
    const change = async (name: string, work: (file: FileSystemWritableFileStream) => unknown) => {
      const handle = await folder.getFileHandle(name);
      const file = await handle.createWritable({ keepExistingData: true });
      await work(file);
      await file.close();
    };
    const [half, spotted] = names as [string, string];
    const { size } = await (await folder.getFileHandle(half)).getFile();
    await change(half, (file) => file.truncate(size / 2));
    const blank = new Uint8Array(20_000);
    await change(spotted, (file) => file.write({ type: "write", position: 40_000, data: blank }));
  }, Object.keys(whole).slice(-2));

  await page.getByRole("link", { name: /Modo pianista/ }).click();
  await load(page);
  await button(page, "Empezar").click();
  await expect(button(page, /^Mezcla/)).toHaveAccessibleName(/no se pudo leer/, {
    timeout: 20_000,
  });
  await button(page, /^Mezcla/).click();
  await expect(page.getByRole("alert")).toContainText("Al volver a cargar la canción se arregla");
  await expect(page.getByText(/^Compás [23] de/)).toBeVisible({ timeout: 15_000 });

  // Al cargarla de nuevo están todas enteras.
  await button(page, "Pausa").click();
  await button(page, "Volver al inicio").click();
  await page.getByRole("link", { name: /Modo pianista/ }).click();
  await load(page);
  expect(await saved(page)).toEqual(whole);
});

test("si se cae el que lee las pistas, viene otro y la música sigue", async ({ page }) => {
  await listen(page);
  await page.goto("/#pianista");
  await load(page);
  await button(page, "Empezar").click();
  await expect(page.getByText("Compás 1 de 4")).toBeVisible({ timeout: 10_000 });
  const [reader] = await readers(page);
  await reader?.evaluate(() => {
    Atomics.wait = () => {
      throw new Error("de prueba");
    };
  });
  // Hay tres segundos guardados: después de eso, lo que suena lo leyó otro.
  for (let second = 0; second < 6; second++) {
    await page.waitForTimeout(1000);
    expect((await heard(page)).left).toBeGreaterThan(0.05);
  }
  const left = await readers(page);
  expect(left).toHaveLength(1);
  expect(left[0]).not.toBe(reader);
});

test("un doble toque no hace dos cosas", async ({ page }) => {
  await page.goto("/#pianista");
  await load(page);
  for (const [width, height] of [
    [402, 714],
    [844, 390],
    [1366, 768],
  ] as const) {
    await page.setViewportSize({ width, height });
    await page.waitForTimeout(DOUBLE_TAP);
    const { x, y, width: wide, height: tall } = await box(button(page, /^Empezar/));
    for (const side of [0.2, 0.5, 0.8]) {
      const spot = [x + wide * side, y + tall / 2] as const;
      await page.mouse.click(...spot);
      await page.waitForTimeout(250);
      await page.mouse.click(...spot);
      await expect(page.getByText(/^Entra en|^Compás/).first()).toBeVisible();
      await expect(button(page, "Pausa")).toBeVisible();
      await expect(button(page, "Cancelar")).toHaveCount(0);
      await expect(button(page, "Repetiendo")).toHaveCount(0);
      await page.waitForTimeout(DOUBLE_TAP);
      await button(page, "Pausa").click();
      await page.waitForTimeout(DOUBLE_TAP);
      // Vuelve al principio, si es que llegó a empezar.
      await page.keyboard.press("Home");
      await page.waitForTimeout(DOUBLE_TAP);
    }
  }
});

test("un doble toque no cierra el panel que abre, ni toca lo que hay adentro", async ({ page }) => {
  await page.goto("/#cargar");
  await choose(page, "Firme");
  const open = page.getByRole("dialog");
  // Uno está bien arriba, donde queda lo oscuro. En el otro, «Borrar» aparece casi abajo del dedo.
  for (const [name, side] of [
    ["Ponerle un tema", 0.5],
    ["Borrar la canción", 0.98],
  ] as const) {
    const opener = button(page, name);
    await opener.scrollIntoViewIfNeeded();
    await page.waitForTimeout(DOUBLE_TAP);
    const { x, y, width, height } = await box(opener);
    const spot = [x + width / 2, y + height * side] as const;
    await page.touchscreen.tap(...spot);
    await page.waitForTimeout(150);
    await page.touchscreen.tap(...spot);
    await page.waitForTimeout(DOUBLE_TAP);
    await expect(open).toBeVisible();
    await button(page, "Cerrar").click();
    await expect(open).toHaveCount(0);
  }
  // Después de leerlo, sí.
  await button(page, "Borrar la canción").click();
  await page.waitForTimeout(DOUBLE_TAP);
  await open.getByRole("button", { name: "Borrar", exact: true }).click();
  await expect(page).toHaveURL(/#inicio$/);
});

/** Con la canción ya lista, el sonido tarda todo esto en arrancar. A un iPhone exigido le pasa. */
const slowStart = (page: Page, late: number) =>
  page.addInitScript((late) => {
    const { suspend, resume } = AudioContext.prototype;
    globalThis.AudioContext = class extends AudioContext {
      constructor(options?: AudioContextOptions) {
        super(options);
        void suspend.call(this);
      }
      override async resume() {}
    };
    globalThis.AudioWorkletNode = class extends AudioWorkletNode {
      constructor(context: BaseAudioContext, name: string, options?: AudioWorkletNodeOptions) {
        super(context, name, options);
        setTimeout(() => void resume.call(context as AudioContext), late);
      }
    };
  }, late);

test("si el sonido tarda en arrancar, lo espera", async ({ page }) => {
  await slowStart(page, 3000);
  await page.goto("/#pianista");
  // Aunque aparezca un instante, justo ahí pueden estar por tocar «Empezar».
  await page.evaluate(() => {
    new MutationObserver(() => {
      if (/Volver a sonar|Otra vez/.test(document.body.textContent)) document.title = "de más";
    }).observe(document.body, { subtree: true, childList: true, characterData: true });
  });
  await button(page, "Cargar la canción").click();
  // Incluye armar la canción de ejemplo, que en una compu ocupada lleva más que todo lo demás.
  await expect(button(page, /^Empezar/)).toBeEnabled({ timeout: 90_000 });
  await expect(page).not.toHaveTitle("de más");
});

test("y si no arranca, lo dice", async ({ page }) => {
  await slowStart(page, 600_000);
  await page.goto("/#pianista");
  await button(page, "Cargar la canción").click();
  await expect(button(page, /^Volver a sonar/)).toBeVisible({ timeout: 90_000 });
  // Con el motor callado, tampoco parece que se esté repitiendo una parte.
  await expect(page.getByText(/^Otra vez/)).toHaveCount(0);
});

test("todo lo que se usa tocando entra en la pantalla, sin deslizar", async ({ page }) => {
  await page.goto("/#pianista");
  await load(page);
  const fits = async (...groups: Locator[]) => {
    const size = page.viewportSize() as { width: number; height: number };
    const whole = await page.evaluate(() => {
      const { scrollWidth: width, scrollHeight: height } = document.documentElement;
      return { width, height };
    });
    expect(whole).toEqual(size);
    expect(await cut(page)).toEqual([]);
    expect(await broken(page)).toEqual([]);
    for (const group of groups) {
      for (const control of await group.getByRole("button").all()) {
        await expect(control).toBeInViewport({ ratio: 1 });
      }
    }
  };
  const views = page.getByRole("navigation");
  const map = page.getByRole("group", { name: "Partes de la canción" });
  const names = ["Repetir", "Una vez más", /^Siguiente ya/, "Bajar la banda", "Solo pad", "Pausa"];
  await button(page, "Empezar").click();
  await expect(page.getByText("Compás 1 de 4")).toBeVisible({ timeout: 10_000 });
  for (const [width, height] of SIZES) {
    await page.setViewportSize({ width, height });
    for (const view of ["Mezcla", "De a uno", "Pads", "Letra"]) {
      await button(page, view).click();
      await fits(views, map);
      expect(await bare(map)).toBe(0);
      for (const name of [...names, "Terminar"]) {
        await expect(button(page, name)).toBeInViewport({ ratio: 1 });
      }
    }
  }
  // Lo que se toca no se queda con el teclado: la barra espaciadora siempre pausa.
  await button(page, "Mezcla").click();
  await page.getByRole("slider", { name: "Master" }).click();
  await page.keyboard.press("Space");
  await expect(button(page, /^Seguir desde/)).toBeVisible();
  // La letra es lo que se mira de lejos: va tan grande como entre.
  await button(page, "Letra").click();
  await map.getByRole("button", { name: "Verso 1" }).click();
  for (const [width, height] of SIZES) {
    await page.setViewportSize({ width, height });
    await expect.poll(() => lyrics(page)).toEqual({ whole: true, larger: false });
    // Lo que sigue va con cómo empieza, que es largo: el nombre se lee igual.
    expect(await cut(page)).toEqual([]);
  }
  await button(page, "Orden").click();
  for (const [width, height] of SIZES) {
    await page.setViewportSize({ width, height });
    for (const view of ["Partes", "Orden"]) {
      await button(page, view).click();
      await fits(views);
      for (const name of ["Escuchar", "Deshacer", "Listo"]) {
        await expect(button(page, name)).toBeInViewport({ ratio: 1 });
      }
    }
  }
  // Girar el equipo o agregar una parte puede sumar una fila: las ondas siguen ahí, sin parpadear. Se hacen
  // las dos cosas juntas, antes de que el navegador pinte nada, y se mira cuadro por cuadro.
  await page.setViewportSize({ width: 1366, height: 768 });
  const again = await button(page, "Una vez más").elementHandle();
  const drawn = page.getByRole("group", { name: "Así va a ir" }).evaluate(async (map, again) => {
    const { port1, port2 } = new MessageChannel();
    await new Promise<void>((turned) => {
      port1.onmessage = () => (innerWidth === 402 ? turned() : port2.postMessage(null));
      port2.postMessage(null);
    });
    again?.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
    const frames: number[] = [];
    while (frames.length < 4) {
      await new Promise(requestAnimationFrame);
      const parts = [...map.querySelectorAll("button")];
      frames.push(parts.filter((part) => part.querySelector("path[d^=M]")).length);
    }
    return frames;
  }, again);
  await page.setViewportSize({ width: 402, height: 714 });
  expect(await drawn).toEqual([9, 9, 9, 9]);
});

test("un nombre largo se lee entero, también cuando su parte se enciende", async ({ page }) => {
  const names = ["Instrumental", "Pre-coro 2", "Espontáneo", "Interludio", "Puente instrumental"];
  names.push("Congregación", "Acompañamiento", "Coro final a capela");
  const parts = names.map((name, n) => ({ bar: n * 4, name, kind: "interlude", early: 0 }));
  const order = [...parts, ...parts, ...parts].slice(0, 20).map((_, n) => n % parts.length);
  await page.addInitScript((saved) => {
    localStorage.setItem("arreglo En la cruz", saved);
  }, JSON.stringify({ parts, order }));
  await page.goto("/#pianista");
  await load(page);
  const map = page.getByRole("group", { name: "Partes de la canción" }).getByRole("button");
  for (const [width, height] of SIZES) {
    await page.setViewportSize({ width, height });
    for (const [n, name] of names.entries()) {
      await map.nth(n).click();
      await expect(playing(page)).toContainText(name);
      expect(await cut(page)).toEqual([]);
    }
  }
});

test("las licencias de lo que lleva adentro se leen en la app", async ({ page }) => {
  await page.goto("/#acerca");
  await expect(page.getByText("AGPL, versión 3 o posterior")).toBeVisible();
  await page.getByText("Las de todas las piezas").click();
  const list = page.locator("pre").last();
  for (const piece of ["symphonia", "flacenc", "react-dom", "lucide-react", "geist-mono"]) {
    await expect(list).toContainText(`${piece} `);
  }
  await expect(list).toContainText("Mozilla Public License");
  await page.getByText("La de WorshipFlow (AGPL)").click();
  await expect(page.locator("pre").first()).toContainText("GNU AFFERO GENERAL PUBLIC LICENSE");
});

test("si está abierta en otra pestaña avisa, y al cerrarla sigue", async ({ page, context }) => {
  await page.goto("/#pianista");
  await load(page);

  const second = await context.newPage();
  await second.goto("/#pianista");
  await button(second, "Cargar la canción").click();
  await expect(second.getByText("La app está abierta en otra pestaña")).toBeVisible();
  await second.waitForTimeout(DOUBLE_TAP);
  // La primera se cierra cuando la segunda ya está insistiendo.
  await button(second, "Probar de nuevo").click();
  await page.close();
  await expect(button(second, "Empezar")).toBeVisible();
});

test.describe("si falta bajar una parte de la app", () => {
  test.use({ serviceWorkers: "block" });

  test("lo dice, y con internet sigue sin recargar", async ({ page }) => {
    // El navegador anota en la consola cada descarga que falla.
    page.removeAllListeners("console");
    let missing = true;
    await page.route("**/engine-*.wasm", (route) =>
      missing ? route.fulfill({ status: 404 }) : route.continue(),
    );
    await page.goto("/#pianista");
    await button(page, "Cargar la canción").click();
    await expect(page.getByText("Falta bajar una parte de la app")).toBeVisible({
      timeout: 60_000,
    });
    missing = false;
    await page.waitForTimeout(DOUBLE_TAP);
    await button(page, "Probar de nuevo").click();
    await expect(button(page, "Empezar")).toBeVisible({ timeout: 60_000 });
  });

  test("si es para arrancar, avisa en vez de quedar en blanco", async ({ page }) => {
    page.removeAllListeners("console");
    const notice = page.getByText("Falta bajar una parte de la app");
    for (const file of ["**/assets/index-*.js", "**/assets/index-*.css"]) {
      await page.route(file, (route) => route.abort());
      await page.goto("/");
      await expect(notice).toBeVisible();
      await page.unroute(file);
      await button(page, "Probar de nuevo").click();
      await expect(page.getByRole("link", { name: /Modo pianista/ })).toBeVisible();
      await expect(notice).toBeHidden();
    }
  });
});
