/** Los avisos por MIDI a otros programas: qué letra va y qué parte empieza. */
import { readFile } from "node:fs/promises";
import type { Page } from "@playwright/test";
import { button, expect, load, playing, SONG, stored, test } from "./help";
import { spilled } from "./looks";

/** Dos programas de mentira que anotan lo que les llega y para cuándo es. */
const plug = (page: Page) =>
  page.addInitScript(() => {
    const sent: { to: string; data: number[]; at: number; early: number }[] = [];
    const output = (name: string) => ({
      ...{ name, state: "connected" },
      send: (data: number[], at: number) =>
        sent.push({ to: name, data: [...data], at, early: at - performance.now() }),
    });
    const outputs = new Map([
      ["1", output("Proyector")],
      ["2", output("Luces")],
    ]);
    const access = { inputs: new Map(), outputs, onstatechange: null };
    Object.assign(navigator, { requestMIDIAccess: async () => access });
    Object.assign(globalThis, { sent });
  });

interface Note {
  to: string;
  note: number;
  force: number;
  channel: number;
  /** Milisegundos, en la hora de la página. */
  at: number;
}

/** Las notas que se apretaron, en orden. */
const notes = async (page: Page): Promise<Note[]> => {
  const sent = await page.evaluate(
    () => (globalThis as unknown as { sent: { to: string; data: number[]; at: number }[] }).sent,
  );
  return sent
    .filter(({ data: [status = 0] }) => (status & 0xf0) === 0x90)
    .map(({ to, data: [status = 0, note = 0, force = 0], at }) => ({
      ...{ to, note, force, at },
      channel: (status & 0x0f) + 1,
    }));
};

/** Los del reloj. */
const [PULSE, START, STOP] = [0xf8, 0xfa, 0xfc];
const SLIDE = 19;
const BLANK = 1;
const [INTRO, VERSE, , CHORUS] = [60, 61, 62, 63];
/** Un compás del himno de ejemplo. */
const BAR = (4 * 60_000) / 84;

test("mientras tocan, avisa qué diapositiva va y qué parte empieza, justo a tiempo", async ({
  page,
}) => {
  await plug(page);
  await page.goto("/#avisos");
  await button(page, "Buscar").click();
  const where = page.getByRole("combobox", { name: "A quién avisarle" });
  await expect(where).toHaveValue("");
  await where.selectOption("Luces");
  await expect(page.getByText("Conectado: Luces.")).toBeVisible();
  await page.getByRole("combobox", { name: "Canal MIDI" }).selectOption("2");
  await page.getByRole("switch", { name: /^Avisar qué parte empieza/ }).click();

  // Se prueba cada una, y suena en el otro programa.
  await button(page, "Probar: Coro").click();
  expect(await notes(page)).toMatchObject([{ to: "Luces", note: CHORUS, force: 127, channel: 2 }]);

  // Quedó guardado, y al tocar se conecta solo.
  await page.goto("/#pianista");
  await page.reload();
  await load(page);
  await expect.poll(() => notes(page)).toMatchObject([{ note: BLANK }]);
  await button(page, "Empezar").click();
  await expect(playing(page)).toHaveText("Verso 1", { timeout: 40_000 });
  await expect.poll(async () => (await notes(page)).length).toBeGreaterThanOrEqual(4);
  const [, intro, slide, verse] = await notes(page);
  expect(intro).toMatchObject({ note: INTRO, force: 127 });
  // La letra va medio compás antes, para llegar a leerla.
  expect(slide).toMatchObject({ note: SLIDE, force: 1 });
  expect(verse).toMatchObject({ note: VERSE, force: 127 });
  const bars = ((verse?.at ?? 0) - (intro?.at ?? 0)) / BAR;
  expect(Math.abs(bars - Math.round(bars)) * BAR).toBeLessThan(60);
  expect(Math.abs((verse?.at ?? 0) - (slide?.at ?? 0) - BAR / 2)).toBeLessThan(60);

  // Si saltan, la que viene de verdad.
  await button(page, /^Coro/).first().click();
  await button(page, /^Saltar ya Coro/).click();
  await expect(playing(page)).toHaveText("Coro", { timeout: 20_000 });
  const after = (await notes(page)).slice(4);
  expect(after.filter(({ note }) => note !== SLIDE)).toMatchObject([{ note: CHORUS }]);
  expect(after.at(-1)).toMatchObject({ note: CHORUS });
});

test("el tempo va a otro aparato, parejo, y sigue igual aunque salten", async ({ page }) => {
  await plug(page);
  await page.goto("/#avisos");
  await button(page, "Buscar").click();
  await page.getByRole("combobox", { name: "A quién mandarle el tempo" }).selectOption("Luces");
  await expect(page.getByText(/^Va desde que la app cuenta/)).toBeVisible();
  const size = page.viewportSize();
  await page.setViewportSize({ width: 320, height: 640 });
  expect(await spilled(page)).toEqual([]);
  if (size) await page.setViewportSize(size);

  await page.goto("/#pianista");
  await page.reload();
  await load(page);
  const said = () =>
    page.evaluate(() =>
      (globalThis as unknown as { sent: { to: string; data: number[]; at: number }[] }).sent.map(
        ({ to, data: [status = 0], at }) => ({ to, status, at }),
      ),
    );
  await page.waitForTimeout(500);
  expect(await said()).toEqual([]);
  await button(page, "Empezar").click();
  await expect(playing(page)).toHaveText("Verso 1", { timeout: 40_000 });
  await button(page, /^Coro/).first().click();
  await button(page, /^Saltar ya Coro/).click();
  await expect(playing(page)).toHaveText("Coro", { timeout: 20_000 });
  await page.waitForTimeout(2000);
  await button(page, "Pausa").click();
  await expect.poll(async () => (await said()).at(-1)?.status).toBe(STOP);

  const all = await said();
  expect(new Set(all.map(({ to }) => to))).toEqual(new Set(["Luces"]));
  expect(all.filter(({ status }) => status !== PULSE).map(({ status }) => status)).toEqual([
    START,
    STOP,
  ]);
  const pulses = all.filter(({ status }) => status === PULSE).map(({ at }) => at);
  const every = BAR / 4 / 24;
  const [first = 0, last = 0] = [pulses[0], pulses.at(-1)];
  // Ni uno de más ni uno de menos, en todo ese rato.
  expect(Math.abs((last - first) / every - (pulses.length - 1))).toBeLessThan(0.5);
  const gaps = pulses.slice(1).map((at, index) => at - (pulses[index] ?? 0));
  expect(Math.max(...gaps.map((gap) => Math.abs(gap - every)))).toBeLessThan(every / 4);
});

test("la letra se guarda para el otro programa, y si no está conectado lo dice", async ({
  page,
}) => {
  await plug(page);
  const lines = [
    { bar: 0, text: "[D]Canta fuerte la primera" },
    { bar: 2, text: "y des[G]pués la segunda" },
  ];
  const songs = [
    { ...SONG, lines },
    { ...SONG, id: "otra", title: "Sin letra" },
  ];
  await stored(page, { canciones: songs });
  await page.goto("/#avisos");
  await button(page, "Buscar").click();
  await page.getByRole("combobox", { name: "A quién avisarle" }).selectOption("Proyector");
  const same = page.getByRole("region", { name: "La misma letra allá" });
  await expect(same.getByRole("button")).toHaveText(["La de antes"]);
  const [file] = await Promise.all([
    page.waitForEvent("download"),
    button(page, "Guardar la letra de La de antes").click(),
  ]);
  expect(file.suggestedFilename()).toBe("La de antes.txt");
  expect(await readFile(await file.path(), "utf8")).toBe(
    "Canta fuerte la primera\ny después la segunda",
  );
  await page.goto("/#antes");
  await expect(page.getByText("Conectado: Proyector")).toBeVisible();

  // Otro día el proyector está apagado.
  await page.addInitScript(() => {
    const access = { inputs: new Map(), outputs: new Map(), onstatechange: null };
    Object.assign(navigator, { requestMIDIAccess: async () => access });
  });
  await page.reload();
  await expect(page.getByText("No se ve Proyector")).toBeVisible();
  await page.goto("/#avisos");
  await expect(page.getByText("No se ve Proyector.")).toBeVisible();
  await expect(button(page, "Probar: Mostrar una diapositiva")).toBeDisabled();
});
