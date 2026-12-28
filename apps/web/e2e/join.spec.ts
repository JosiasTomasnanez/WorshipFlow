import type { Page } from "@playwright/test";
import { apart } from "./apart";
import { type Band, lead, type Second, secondApp } from "./band";
import { button, DOUBLE_TAP, expect, load, playing, test } from "./help";
import { broken, cut } from "./looks";

/** Entrar a la banda desde la misma app, sin pasar por el navegador. */
let band: Band;
let desk: Second;
test.beforeEach(async ({ page, browser, baseURL }) => {
  band = await lead(page, browser);
  desk = await secondApp(browser, baseURL);
});
test.afterEach(async () => {
  await band.stop();
  desk.stop();
});

/** Con la canción abierta, empieza a compartir. Devuelve el código. */
async function share(page: Page) {
  await page.goto("/#banda");
  await page.getByRole("switch", { name: "Compartir por el wifi" }).click();
  const code = (await page.getByText(/^\d{4}$/).textContent()) as string;
  await page.goto("/#pianista");
  await load(page);
  return code;
}
const code = (page: Page) => page.getByRole("textbox", { name: /^El código/ });
const sharing = (page: Page) => page.getByRole("switch", { name: "Compartir por el wifi" });

test("con el código solo, se ve lo que suena sin salir de la app", async ({ page }) => {
  test.setTimeout(Number(process.env.LIMITE ?? 100_000));
  const right = await share(page);
  const other = await desk.open({ hosts: [band.address] });
  await other.goto("/");
  await other.getByRole("link", { name: /^Banda conectada/ }).click();
  await expect(button(other, "Entrar")).toBeDisabled();
  await code(other).fill(right === "1234" ? "4321" : "1234");
  await other.getByRole("textbox", { name: /^Tu nombre/ }).fill("Dami");
  await button(other, "Entrar").click();
  await expect(other.getByRole("alert")).toContainText("Ese código no es", { timeout: 10_000 });
  await code(other).fill(right);
  await button(other, "Entrar").click();
  await expect(playing(other)).toHaveText("Intro");
  expect([await cut(other), await broken(other)]).toEqual([[], []]);

  await button(page, "Empezar").click();
  await expect(other.getByText(/^Compás \d+ de \d+$/)).toBeAttached({ timeout: 15_000 });
  const gaps = (await apart(page, other, 6000)).map(({ seen }) => Math.abs(seen));
  expect(gaps.length).toBeGreaterThan(1);
  expect(Math.max(...gaps)).toBeLessThan(100);

  // Si el sistema cierra la app, al volver sigue ahí.
  await other.reload();
  await expect(other.getByText(/^Compás \d+ de \d+$/)).toBeAttached({ timeout: 15_000 });

  // Y se sale con la flecha: el que dirige ni se entera.
  await other.waitForTimeout(DOUBLE_TAP);
  await button(other, "Salir de la banda").click();
  await expect(sharing(other)).not.toBeChecked();
  await expect(code(other)).toHaveValue(right);
  await expect(button(page, "Pausa")).toBeVisible();
});

test("si nadie comparte lo dice, y se puede escribir la dirección", async ({ page }) => {
  const right = await share(page);
  const other = await desk.open();
  await other.goto("/#banda");
  await code(other).fill(right);
  await button(other, "Entrar").click();
  await expect(other.getByRole("alert")).toContainText("No encuentro ninguno compartiendo");
  await other.getByRole("textbox", { name: /^La dirección/ }).fill(band.address);
  await button(other, "Entrar").click();
  await expect(playing(other)).toHaveText("Intro");
  // Mostrando la letra en grande, también se puede salir.
  await button(other, "Mi pantalla").click();
  await button(other, "Coristas").click();
  // Los botones aparecen al mover algo.
  await other.mouse.move(100, 200);
  await button(other, "Mi pantalla").click();
  await button(other, "Salir de la banda").click();
  await expect(sharing(other)).toBeVisible();
});

test("si al que dirige le cambió la dirección, lo encuentra solo", async ({ page }) => {
  const right = await share(page);
  const other = await desk.open({ hosts: [band.address] });
  await other.goto("/#banda");
  await other.evaluate(
    ([key, value]) => localStorage.setItem(key as string, value as string),
    ["respaldo: a quién sigue", JSON.stringify({ host: "127.0.0.1:9", code: right })],
  );
  await other.goto("/#seguir//banda");
  await other.reload();
  await expect(
    other.getByRole("heading", { name: "No encuentro al equipo que dirige" }),
  ).toBeVisible();
  await expect(playing(other)).toHaveText("Intro", { timeout: 25_000 });
});

test("escanea el código con la cámara, adentro de la app", async ({ page }) => {
  await page.goto("/#banda");
  await sharing(page).click();
  const drawing = page.getByRole("img", { name: "Código para escanear con la cámara" });
  const picture = (await drawing.screenshot()).toString("base64");
  await page.goto("/#pianista");
  await load(page);

  const other = await desk.open();
  // La cámara: primero muestra otra cosa, y después el código del que dirige.
  await other.addInitScript((picture) => {
    const canvas = document.createElement("canvas");
    Object.assign(canvas, { width: 1280, height: 720 });
    const paper = canvas.getContext("2d") as CanvasRenderingContext2D;
    const image = new Image();
    image.src = `data:image/png;base64,${picture}`;
    const start = performance.now();
    setInterval(() => {
      paper.fillStyle = "#565";
      paper.fillRect(0, 0, 1280, 720);
      if (!image.complete || performance.now() - start < 1500) return;
      paper.setTransform(1, 0.08, -0.06, 1, 420, 120);
      paper.drawImage(image, 0, 0, 420, 420);
      paper.resetTransform();
    }, 60);
    const camera = { kind: "videoinput" } as MediaDeviceInfo;
    navigator.mediaDevices.enumerateDevices = async () => [camera];
    navigator.mediaDevices.getUserMedia = async () => {
      const stream = canvas.captureStream(15);
      Object.assign(globalThis, { stream });
      return stream;
    };
  }, picture);
  await other.goto("/#banda");
  await button(other, "Escanear el código").click();
  await expect(button(other, "Mi pantalla")).toBeVisible({ timeout: 20_000 });
  await expect(playing(other)).toHaveText("Intro");
  // No queda prendida.
  const live = () =>
    other.evaluate(() =>
      (globalThis as unknown as { stream: MediaStream }).stream
        .getTracks()
        .some(({ readyState }) => readyState === "live"),
    );
  expect(await live()).toBe(false);
});

test("si no dejan usar la cámara, dice qué hacer", async () => {
  const other = await desk.open();
  await other.addInitScript(() => {
    const camera = { kind: "videoinput" } as MediaDeviceInfo;
    navigator.mediaDevices.enumerateDevices = async () => [camera];
    navigator.mediaDevices.getUserMedia = async () => {
      throw new DOMException("no", "NotAllowedError");
    };
  });
  await other.goto("/#banda");
  await button(other, "Escanear el código").click();
  await expect(other.getByText(/^La app no tiene permiso para usar la cámara/)).toBeVisible();
  await button(other, "Cerrar").click();
  await expect(code(other)).toBeVisible();
});
