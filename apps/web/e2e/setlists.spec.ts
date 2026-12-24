import type { Page } from "@playwright/test";
import { box, button, expect, test } from "./help";
import { multitrack } from "./multitrack";

/** Carga una canción propia con ese nombre y vuelve al inicio. */
async function own(page: Page, name: string) {
  await page.goto("/#cargar");
  const file = await multitrack();
  await page
    .getByLabel("Elegir archivos")
    .setInputFiles({ ...file, name: `${name} - Grupo de Prueba - D - 120bpm.zip` });
  await expect(page.getByRole("textbox", { name: "Nombre de la canción" })).toHaveValue(name, {
    timeout: 60_000,
  });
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
