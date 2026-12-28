/** Elegir qué hace cada pedal, cada tecla y cada botón de un teclado MIDI, y usarlos tocando. */
import type { Page } from "@playwright/test";
import { button, DOUBLE_TAP, expect, playing, test } from "./help";

/** Un teclado MIDI de mentira: acá no hay ninguno enchufado. */
const plug = (page: Page) =>
  page.addInitScript(() => {
    const input = { name: "Teclado", state: "connected", onmidimessage: null as unknown };
    const access = { inputs: new Map([["1", input]]), outputs: new Map(), onstatechange: null };
    Object.assign(navigator, { requestMIDIAccess: async () => access });
    Object.assign(globalThis, {
      sendMidi: (...data: number[]) =>
        (input.onmidimessage as ((event: unknown) => void) | null)?.({
          data: new Uint8Array(data),
        }),
    });
  });
const send = (page: Page, ...data: number[]) =>
  page.evaluate(
    (data) =>
      (globalThis as unknown as { sendMidi: (...data: number[]) => void }).sendMidi(...data),
    data,
  );

test("se elige qué hace cada pedal y cada tecla de un teclado MIDI, y sirve para tocar", async ({
  page,
}) => {
  await plug(page);
  await page.goto("/#pedales");
  const sheet = page.getByRole("dialog");
  const usual = page.getByRole("region", { name: "Los que ya vienen" });
  const own = page.getByRole("region", { name: "Los que elegiste" });
  await expect(usual.getByRole("button", { name: /^Page Down/ })).toContainText("siguiente ya");

  // Un pedal de pasar páginas.
  await page.keyboard.press("PageDown");
  await expect(sheet.getByRole("heading")).toHaveText("Page Down");
  // Se abrió solo: recién se puede tocar cuando dio tiempo a leerlo.
  await page.waitForTimeout(DOUBLE_TAP);
  await sheet.getByRole("button", { name: "La parte que sigue" }).click();
  await expect(own.getByRole("button")).toHaveText(["Page DownLa parte que sigue"]);

  // Una tecla del piano.
  await button(page, "Conectarlo").click();
  await expect(page.getByText("Conectado: Teclado.")).toBeVisible();
  await send(page, 0x90, 36, 90);
  await expect(sheet.getByRole("heading")).toHaveText("Nota Do (36)");
  await page.waitForTimeout(DOUBLE_TAP);
  await sheet.getByRole("button", { name: "Empezar, y después siguiente ya" }).click();
  await expect(own.getByRole("button")).toHaveCount(2);

  // Tocando, cada uno hace lo que le eligieron. Quedó guardado, y se conecta solo.
  await page.goto("/#pianista");
  await page.reload();
  await button(page, "Cargar la canción").click();
  await expect(button(page, /^Empezar/)).toBeVisible({ timeout: 90_000 });
  await page.waitForTimeout(DOUBLE_TAP);
  await page.keyboard.press("PageDown");
  await expect(playing(page)).toHaveText("Verso 1");
  // Lo demás que toque en el piano no hace nada.
  await send(page, 0x90, 60, 90);
  await send(page, 0xb0, 64, 127);
  await expect(button(page, /^Empezar/)).toBeVisible();
  await send(page, 0x90, 36, 90);
  await expect(button(page, /^Empezar/)).toBeHidden();
  await expect(button(page, /^Siguiente ya/)).toBeVisible({ timeout: 20_000 });
});

test("sin permiso o sin MIDI lo dice, y un pedal vuelve a lo de siempre", async ({ page }) => {
  await page.addInitScript(() => {
    Object.assign(navigator, { requestMIDIAccess: () => Promise.reject(new Error("no")) });
  });
  await page.goto("/#pedales");
  await button(page, "Conectarlo").click();
  await expect(page.getByText("El equipo no dio permiso.")).toBeVisible();
  await expect(button(page, "Probar de nuevo")).toBeVisible();

  const sheet = page.getByRole("dialog");
  const own = page.getByRole("region", { name: "Los que elegiste" });
  await page.keyboard.press("b");
  await sheet.getByRole("button", { name: "Terminar" }).click();
  await expect(own.getByRole("button")).toHaveText(["BTerminar"]);
  await own.getByRole("button").click();
  await sheet.getByRole("button", { name: "Nada" }).click();
  await expect(own).toBeHidden();
});
