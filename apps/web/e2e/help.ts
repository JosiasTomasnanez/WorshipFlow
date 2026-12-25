/** Lo que usan todas las pruebas de la app. */
import { type Browser, test as base, expect, type Locator, type Page } from "@playwright/test";
import { multitrack } from "./multitrack";

export { expect };

/** Cualquier error en la consola es una falla, aunque la pantalla se vea bien. */
export const test = base.extend({
  page: async ({ page }, use) => {
    page.on("pageerror", (error) => {
      throw error;
    });
    page.on("console", (message) => {
      if (message.type() === "error")
        throw new Error(`${message.text()} ${message.location().url}`);
    });
    // Para probar todo como anda en un equipo que necesita más reserva.
    if (process.env.E2E_AMPLE) {
      await page.addInitScript(() => localStorage.setItem("audio: más reserva", "true"));
    }
    await use(page);
  },
});

export const button = (page: Page, name: string | RegExp) =>
  page.getByRole("button", { name, exact: typeof name === "string" });

/** Más rápido que esto, y si cambiaron los botones, dos toques son uno solo. */
export const DOUBLE_TAP = 700;

export const box = async (control: Locator) =>
  (await control.boundingBox()) as { x: number; y: number; width: number; height: number };

/** La parte que está sonando. */
export const playing = (page: Page) => page.getByRole("heading", { level: 2 });

/** Abre la canción de ejemplo. La primera vez la tiene que armar. */
export async function load(page: Page) {
  await button(page, "Cargar la canción").click();
  await expect(button(page, "Empezar")).toBeVisible({ timeout: 90_000 });
  await page.waitForTimeout(DOUBLE_TAP);
}

/** Elige una canción con ese nombre, y espera a que esté cargada. */
export async function choose(page: Page, name: string, extra?: Parameters<typeof multitrack>[0]) {
  const file = await multitrack(extra);
  await page
    .getByLabel("Elegir archivos")
    .setInputFiles({ ...file, name: `${name} - Grupo de Prueba - D - 120bpm.zip` });
  await expect(page.getByRole("textbox", { name: "Nombre de la canción" })).toHaveValue(name, {
    timeout: 60_000,
  });
}

/** Carga una canción propia con ese nombre y vuelve al inicio. */
export async function own(page: Page, name: string) {
  await page.goto("/#cargar");
  await choose(page, name);
  await page.goto("/#inicio");
}

/** Una canción de dieciséis segundos, como la guardaba la primera versión. Las pistas no están. */
export const SONG = {
  ...{ id: "vieja", added: 1, title: "La de antes", credits: "", key: "D", otherKey: null },
  ...{ sampleRate: 44_100, sound: { start: 0, end: 16, fades: 16 }, left: [], pickup: 0 },
  tracks: [{ id: "0", file: "x", name: "Piano", kind: "keys", on: true, damaged: false }],
  tempo: [{ start: 0, bpm: 120, beatsPerBar: 4, beatUnit: 4, bars: 8 }],
  ...{ tempoSource: "click", first: 0, bars: 8, partsSource: "voice", order: null },
  parts: [{ bar: 0, name: "Verso", kind: "verse", early: 0 }],
  ...{ lines: [], chords: [], wave: Array(128).fill(50), spoken: [] },
};

/** Deja eso guardado en el equipo, como si fuera de otro día. Va antes de abrir la app. */
export async function stored(page: Page, stores: Record<string, readonly { id: string }[]>) {
  // El dibujo del ícono es de la misma dirección, y no abre la app: así se llega antes que ella.
  await page.goto("/icon.svg");
  await page.evaluate(
    (stores) =>
      new Promise<void>((resolve, reject) => {
        const request = indexedDB.open("worshipflow", 1);
        request.onupgradeneeded = () => {
          request.result.createObjectStore("dibujos");
          for (const [name, items] of Object.entries(stores)) {
            const store = request.result.createObjectStore(name, { keyPath: "id" });
            for (const item of items) store.put(item);
          }
        };
        request.onsuccess = () => {
          request.result.close();
          resolve();
        };
        request.onerror = () => reject(request.error);
      }),
    stores,
  );
}

/** Otro equipo: no tiene nada de lo que hay en el primero. */
export async function another(browser: Browser): Promise<Page> {
  const context = await browser.newContext();
  const page = await context.newPage();
  page.on("pageerror", (error) => {
    throw error;
  });
  return page;
}

/** Las filas del repertorio que se está armando. */
export const rows = (page: Page) =>
  page.getByRole("list", { name: "Repertorio" }).getByRole("listitem");

/** Una de las tarjetas de «Ajustar». */
export const card = (page: Page, title: string) =>
  page.locator("section").filter({ has: page.getByRole("heading", { name: title, exact: true }) });

/** Las pistas guardadas en el equipo, y cuánto ocupa cada una. */
export const saved = (page: Page) =>
  page.evaluate(async () => {
    const root = await navigator.storage.getDirectory();
    const folder = await root.getDirectoryHandle("pistas");
    const sizes: Record<string, number> = {};
    for await (const name of folder.keys()) {
      sizes[name] = (await (await folder.getFileHandle(name)).getFile()).size;
    }
    return sizes;
  });
