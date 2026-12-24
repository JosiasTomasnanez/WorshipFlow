import type { Page } from "@playwright/test";
import { box, button, DOUBLE_TAP, expect, load, playing, test } from "./help";
import { heard, listen } from "./listen";
import { multitrack } from "./multitrack";

/** Elige una canción con ese nombre, y espera a que esté cargada. */
async function choose(page: Page, name: string) {
  const file = await multitrack();
  await page
    .getByLabel("Elegir archivos")
    .setInputFiles({ ...file, name: `${name} - Grupo de Prueba - D - 120bpm.zip` });
  await expect(page.getByRole("textbox", { name: "Nombre de la canción" })).toHaveValue(name, {
    timeout: 60_000,
  });
}

/** Carga una canción propia con ese nombre y vuelve al inicio. */
async function own(page: Page, name: string) {
  await page.goto("/#cargar");
  await choose(page, name);
  await page.goto("/#inicio");
}

/** Las filas del repertorio que se está armando. */
const rows = (page: Page) => page.getByRole("list", { name: "Repertorio" }).getByRole("listitem");

test("se arma un repertorio, y al volver otro día está como quedó", async ({ page }) => {
  await own(page, "Firme");
  await page.getByRole("link", { name: /^Armar un repertorio/ }).click();
  // Sin tocar nada no queda ninguno a medio hacer.
  await page.getByRole("link", { name: "Inicio" }).click();
  await page.getByRole("link", { name: /^Armar un repertorio/ }).click();
  await expect(page.getByRole("heading", { level: 1 })).toContainText(
    /^(Hoy, d|Mañana, d|D)omingo/,
  );

  // Las canciones, en el orden en que se las toca.
  await button(page, "Agregar canciones").click();
  await button(page, /^En la cruz/).click();
  await button(page, /^Firme/).click();
  await button(page, "Agregar 2 canciones").click();
  await expect(rows(page)).toHaveCount(2);
  await expect(rows(page).first()).toContainText("En la cruz");
  await page.getByLabel("Día").fill("2031-01-05");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Domingo 5 de enero de 2031");
  await page.getByRole("textbox", { name: "Nombre del repertorio" }).fill("Santa Cena");

  // Un momento con el pad, en el tono de la última.
  await button(page, "Agregar pad o click").click();
  await expect(button(page, "D")).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("textbox", { name: "Cómo se llama" }).fill("Oración");
  await button(page, "Agregar").click();
  await expect(rows(page).nth(2)).toContainText("Pad en D");

  // Se lo arrastra al medio, y a la segunda se le pone una nota.
  const from = await box(button(page, "Mover Oración"));
  const onto = await box(button(page, "Mover Firme"));
  await page.mouse.move(from.x + 20, from.y + 20);
  await page.mouse.down();
  await page.mouse.move(onto.x + 20, onto.y + 10, { steps: 8 });
  await page.mouse.up();
  await expect(rows(page).nth(1)).toContainText("Oración");
  await expect(rows(page).nth(1)).toContainText("Sigue cuando la tocan");
  await button(page, /^Espera/).click();
  await button(page, /^Sigue sola/).click();
  await button(page, /^3 ?Firme/).click();
  await page.getByRole("textbox", { name: "Para acordarse" }).fill("Empieza la voz sola");
  await page.getByRole("dialog").getByRole("button", { name: "Subir" }).click();
  await button(page, "Cerrar").click();

  // Aunque se cierre enseguida, no se pierde nada.
  await page.goto("/");
  await page.reload();
  const row = page.getByRole("link", { name: /^Domingo 5 de enero de 2031/ });
  await expect(row).toContainText("Santa Cena · 2 canciones");
  await expect(row).toContainText(/1\s*En la cruz.*2\s*Firme.*3\s*Oración/);
  await page.getByRole("link", { name: "Cambiar Domingo 5 de enero de 2031" }).click();
  await expect(rows(page).nth(0)).toContainText("Sigue sola");
  await expect(rows(page).nth(1)).toContainText("Empieza la voz sola");

  // El domingo que sigue se repite, y es otro: cambiarlo no toca al primero.
  await button(page, "Repetirlo otro día").click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Domingo 12 de enero de 2031");
  await button(page, /^1 ?En la cruz/).click();
  await button(page, "Sacar del repertorio").click();
  await expect(rows(page)).toHaveCount(2);
  await button(page, "Borrar el repertorio").click();
  await button(page, "Borrar").click();
  await expect(page.getByRole("link", { name: /^Domingo 12/ })).toHaveCount(0);
  await expect(page.getByRole("link", { name: /^Domingo 5/ })).toContainText("2 canciones");

  // Antes de borrar una canción avisa que se la va a extrañar.
  await page.getByRole("link", { name: "Ajustar Firme" }).click();
  await button(page, "Borrar la canción").click();
  await expect(page.getByRole("dialog")).toContainText("Está en un repertorio.");
  await button(page, "Borrar").click();
  await page.getByRole("link", { name: "Cambiar Domingo 5 de enero de 2031" }).click();
  await expect(rows(page).nth(1)).toContainText("No está en este equipo");
});

/** Arma un repertorio con esas canciones, y lo abre para tocarlo. */
async function perform(page: Page, songs: string[], between: () => Promise<void> = async () => {}) {
  await page.getByRole("link", { name: /^Armar un repertorio/ }).click();
  await button(page, "Agregar canciones").click();
  for (const song of songs) await button(page, new RegExp(`^${song}`)).click();
  await button(page, `Agregar ${songs.length} canciones`).click();
  await between();
  await page.getByRole("link", { name: "Tocar" }).click();
}

/** Cómo se pasa de una a la que sigue, contando desde arriba. */
async function link(page: Page, index: number, how: RegExp) {
  await rows(page).nth(index).getByRole("button").last().click();
  await page.getByRole("dialog").getByRole("button", { name: how }).click();
}

const title = (page: Page) => page.getByRole("heading", { level: 1 });

test("un repertorio se toca de corrido, sin que el sonido se corte entre una y otra", async ({
  page,
}) => {
  await listen(page);
  // Cada canción que se abre es una fuente de sonido más.
  await page.addInitScript(() => {
    const Node = globalThis.AudioWorkletNode;
    Object.assign(globalThis, { opened: 0 });
    globalThis.AudioWorkletNode = class extends Node {
      constructor(...args: ConstructorParameters<typeof Node>) {
        super(...args);
        (globalThis as unknown as { opened: number }).opened++;
      }
    };
  });
  const opened = () => page.evaluate(() => (globalThis as unknown as { opened: number }).opened);
  await own(page, "Firme");
  await own(page, "Alabaré");
  await perform(page, ["Firme", "Alabaré"], async () => {
    await link(page, 0, /^Sigue sola/);
    await button(page, "Agregar pad o click").click();
    await page.getByRole("textbox", { name: "Cómo se llama" }).fill("Oración");
    await button(page, "Agregar").click();
    await link(page, 1, /^Sigue sola/);
  });
  await expect(title(page)).toContainText("Firme");
  await load(page);
  await expect.poll(opened).toBe(2);

  // Desde la última parte, para no esperar toda la canción.
  await button(page, "Parte 4").click();
  await button(page, "Empezar").click();
  await expect(page.getByText("Compás 1 de 4")).toBeVisible({ timeout: 10_000 });
  await expect(button(page, /^Sigue sola/)).toHaveAttribute("aria-pressed", "true");
  let quietest = 1;
  await expect
    .poll(
      async () => {
        const { left, right } = await heard(page);
        quietest = Math.min(quietest, left, right);
        return title(page).textContent();
      },
      { timeout: 20_000, intervals: [120] },
    )
    .toContain("Alabaré");
  await expect(playing(page)).toContainText("Parte 1");
  await expect(page.getByText("Compás 1 de 4")).toBeVisible({ timeout: 10_000 });
  // El click no dejó de marcar en ningún momento.
  expect(Math.min(quietest, (await heard(page)).left)).toBeGreaterThan(0.05);
  // La que entra es la que ya estaba lista: no se la abrió de nuevo.
  await expect.poll(opened).toBe(3);

  // Al pad se pasa igual, y de él no se sale solo.
  await button(page, "Parte 4").click();
  await button(page, /^Saltar ya/).click();
  await expect(title(page)).toContainText("Oración", { timeout: 25_000 });
  await expect(page.getByText("Hasta que toques «Terminar».")).toBeVisible();
  await page.waitForTimeout(2500);
  const pad = await heard(page);
  expect(Math.min(pad.left, pad.right)).toBeGreaterThan(0.01);
  expect(await opened()).toBe(3);

  // Con «Terminar» queda todo en silencio, y la flecha deja volver.
  await button(page, "Terminar").click();
  await expect
    .poll(async () => Math.max(...Object.values(await heard(page))), { timeout: 15_000 })
    .toBeLessThan(0.001);
  await button(page, "Volver al inicio").click();
  await expect(page.getByRole("heading", { name: "Repertorios" })).toBeVisible();
});

test("tocando se elige otra de la lista, se pasa ya o se cancela", async ({ page }) => {
  await listen(page);
  await own(page, "Firme");
  await own(page, "Alabaré");
  await own(page, "Grande");
  await perform(page, ["Firme", "Alabaré", "Grande"]);
  await load(page);
  await button(page, "Empezar").click();
  await expect(page.getByText("Compás 1 de 4")).toBeVisible({ timeout: 10_000 });

  // Elegir otra no corta nada: queda como la que sigue.
  await button(page, "1 de 3: Firme").click();
  const list = page.getByRole("dialog");
  await expect(rows(page).nth(0)).toContainText("Suena");
  await expect(rows(page).nth(1)).toContainText("Después");
  await button(page, /^3 ?Grande/).click();
  await expect(rows(page).nth(1)).not.toContainText("Después");
  await expect(rows(page).nth(2)).toContainText("Después");
  await page.waitForTimeout(DOUBLE_TAP);

  // Pasar ahora se puede cancelar mientras no empezó.
  await list.getByRole("button", { name: /^Pasar ahora/ }).click();
  await expect(rows(page).nth(2)).toContainText("Ya viene");
  await page.waitForTimeout(DOUBLE_TAP);
  await list.getByRole("button", { name: /^Cancelar/ }).click();
  await expect(rows(page).nth(2)).toContainText("Después");
  await page.waitForTimeout(DOUBLE_TAP);
  await list.getByRole("button", { name: /^Pasar ahora/ }).click();
  await expect(rows(page).nth(2)).toContainText("Suena", { timeout: 10_000 });
  await button(page, "Cerrar").click();
  await expect(title(page)).toContainText("Grande");
  await expect(page.getByText("Compás 1 de 4")).toBeVisible({ timeout: 10_000 });
  expect((await heard(page)).left).toBeGreaterThan(0.05);

  // Con el teclado, igual que en Playback: el número, o mayúscula y flecha.
  await page.keyboard.press("2");
  await expect(title(page)).toContainText("Alabaré", { timeout: 10_000 });
  await expect(page.getByText("Compás 1 de 4")).toBeVisible({ timeout: 10_000 });
  await button(page, "Pausa").click();
  await expect(button(page, /^Seguir desde el compás/)).toBeVisible();
  await page.waitForTimeout(DOUBLE_TAP);
  await page.keyboard.press("Shift+ArrowLeft");
  await expect(title(page)).toContainText("Firme");
  await expect(button(page, /^Empezar/)).toBeVisible({ timeout: 10_000 });
  await page.keyboard.press("Shift+ArrowRight");
  await expect(title(page)).toContainText("Alabaré");

  // Si se cierra la app en el medio, se vuelve a la misma.
  await page.reload();
  await expect(title(page)).toContainText("Alabaré");
});

test("se suma una canción sin salir del repertorio: antes, cargándola, y tocando, si la piden", async ({
  page,
}) => {
  await listen(page);
  await own(page, "Alabaré");
  await page.getByRole("link", { name: /^Armar un repertorio/ }).click();
  await button(page, "Agregar canciones").click();
  await page.getByRole("link", { name: "Cargar otra canción" }).click();
  // Se arrepiente, y vuelve al mismo.
  await page.getByRole("link", { name: "Repertorio" }).click();
  await button(page, "Agregar canciones").click();
  await page.getByRole("link", { name: "Cargar otra canción" }).click();
  await choose(page, "Firme");
  await page.getByRole("link", { name: "Listo" }).click();
  await expect(rows(page)).toHaveCount(1);
  await expect(rows(page).first()).toContainText("Firme");

  await page.getByRole("link", { name: "Tocar" }).click();
  await load(page);
  await button(page, "Empezar").click();
  await expect(page.getByText("Compás 1 de 4")).toBeVisible({ timeout: 10_000 });
  await button(page, "1 de 1: Firme").click();
  await button(page, "Otra canción").click();
  await button(page, /^Alabaré/).click();
  await button(page, "Agregar 1 canción").click();
  await expect(rows(page).nth(0)).toContainText("Suena");
  await expect(rows(page).nth(1)).toContainText(/Alabaré.*Después/);
  await page.waitForTimeout(DOUBLE_TAP);
  await button(page, /^Pasar ahora/).click();
  await expect(rows(page).nth(1)).toContainText("Suena", { timeout: 10_000 });
  await button(page, "Cerrar").click();
  await expect(page.getByText("Compás 1 de 4")).toBeVisible({ timeout: 10_000 });
  expect((await heard(page)).left).toBeGreaterThan(0.05);

  // Se la corrige y se vuelve a la misma, aunque sea la última.
  await button(page, "Pausa").click();
  await button(page, "2 de 2: Alabaré").click();
  await button(page, "Esta canción").click();
  await button(page, "Corregir la canción").click();
  await expect(page.getByRole("textbox", { name: "Nombre de la canción" })).toHaveValue("Alabaré");
  await page.getByRole("link", { name: "Listo" }).click();
  await expect(title(page)).toHaveText(/2 de 2: .*Alabaré/);
});

test("las canciones guardadas con la versión anterior siguen estando", async ({ page }) => {
  // El dibujo del ícono es de la misma dirección, y no abre la app: así se llega antes que ella.
  await page.goto("/icon.svg");
  await page.evaluate(
    () =>
      new Promise<void>((resolve, reject) => {
        const request = indexedDB.open("worshipflow", 1);
        request.onupgradeneeded = () => {
          request.result.createObjectStore("canciones", { keyPath: "id" }).put({
            ...{
              id: "vieja",
              added: 1,
              title: "La de antes",
              credits: "",
              key: "D",
              otherKey: null,
            },
            ...{ sampleRate: 44_100, sound: { start: 0, end: 16, fades: 16 }, left: [], pickup: 0 },
            tracks: [{ id: "0", file: "x", name: "Piano", kind: "keys", on: true, damaged: false }],
            tempo: [{ start: 0, bpm: 120, beatsPerBar: 4, beatUnit: 4, bars: 8 }],
            ...{ tempoSource: "click", first: 0, bars: 8, partsSource: "voice", order: null },
            parts: [{ bar: 0, name: "Verso", kind: "verse", early: 0 }],
            ...{ lines: [], chords: [], wave: Array(128).fill(50), spoken: [] },
          });
          request.result.createObjectStore("dibujos");
        };
        request.onsuccess = () => {
          request.result.close();
          resolve();
        };
        request.onerror = () => reject(request.error);
      }),
  );
  await page.goto("/");
  await expect(page.getByRole("link", { name: /^La de antes/ })).toBeVisible();
  await page.getByRole("link", { name: /^Armar un repertorio/ }).click();
  await button(page, "Agregar canciones").click();
  await button(page, /^La de antes/).click();
  await button(page, "Agregar 1 canción").click();
  await page.goto("/");
  await expect(page.getByRole("link", { name: /1 canción · 0:16/ })).toBeVisible();
});
