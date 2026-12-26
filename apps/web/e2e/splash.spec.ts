import type { Page } from "@playwright/test";
import { expect, own, test } from "./help";

interface Seen {
  at: number;
  opening: string;
  /** Dónde está el logo de la entrada, y dónde el del inicio. */
  mark: number[] | null;
  logo: number[] | null;
  /** Lo mismo, con el nombre. */
  word: number[] | null;
  name: number[] | null;
}

/** Anota en cada cuadro dónde está cada logo, desde antes de que la app arranque. */
const watch = (page: Page) =>
  page.addInitScript(() => {
    const seen: unknown[] = [];
    Object.assign(globalThis, { seen });
    const place = (what: string) => {
      const found = document.querySelector(what);
      if (!found?.checkVisibility()) return null;
      const { left, top, width, height } = found.getBoundingClientRect();
      return [left, top, width, height];
    };
    const look = () => {
      const { opening = "" } = document.documentElement.dataset;
      const [mark, logo] = [place(".splash-mark"), place("[data-logo]")];
      const [word, name] = [place("#splash p"), place("[data-word]")];
      if (document.body) seen.push({ at: performance.now(), opening, mark, logo, word, name });
      requestAnimationFrame(look);
    };
    requestAnimationFrame(look);
  });
const seen = (page: Page) => page.evaluate(() => (globalThis as unknown as { seen: Seen[] }).seen);

test("al abrir se ve el logo, y va hasta su lugar en el inicio", async ({ page }) => {
  await watch(page);
  await page.goto("/");
  await expect(page.locator("html")).toHaveAttribute("data-opening", "done");
  await expect(page.locator("#splash")).toHaveCount(0);
  await expect(page.locator("[data-logo]")).toBeVisible();
  await page.waitForTimeout(100);
  const frames = await seen(page);
  // Empieza en el medio, donde la deja Android.
  const [first, last] = [frames.find(({ mark }) => mark), frames.findLast(({ mark }) => mark)];
  const { width, height } = page.viewportSize() as { width: number; height: number };
  const [left = 0, top = 0, wide = 0, tall = 0] = first?.mark ?? [];
  expect(Math.abs(left + wide / 2 - width / 2)).toBeLessThan(1);
  expect(Math.abs(top + tall / 2 - height / 2)).toBeLessThan(1);
  // El último cuadro de uno y el primero del otro son el mismo dibujo en el mismo lugar.
  const near = (one: number[] | null = [], other: number[] | null = []) => {
    expect(one).toHaveLength(4);
    for (const [side, place] of (one ?? []).entries()) {
      expect(Math.abs(place - (other?.[side] ?? 0)), `${one} y ${other}`).toBeLessThan(2);
    }
  };
  near(last?.mark, frames.at(-1)?.logo);
  near(last?.word, frames.at(-1)?.name);
  // Es corta.
  expect((last?.at ?? 0) - (first?.at ?? 0)).toBeLessThan(2500);
});

test("se puede tocar apenas empieza a irse", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator("html")).toHaveAttribute("data-opening", "leaving");
  await page.getByRole("link", { name: "Probar este equipo" }).click({ force: true });
  await expect(page).toHaveURL(/#prueba$/);
  // Sin el fundido de una pantalla a otra: con las dos cosas a la vez, un Chrome de 2023 se congelaba.
  await expect(page.locator("html")).not.toHaveAttribute("data-passage");
  await expect(page.locator("#splash")).toHaveCount(0);
  await page.getByRole("link", { name: "Inicio" }).click();
  await expect(page).toHaveURL(/#inicio$/);
  await expect(page.locator("html")).toHaveAttribute("data-passage", "back");
});

test("en otra pantalla no aparece, y sin movimiento se va enseguida", async ({ page }) => {
  await watch(page);
  await own(page, "Firme");
  expect((await seen(page)).filter(({ mark }) => mark)).toEqual([]);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("about:blank");
  await page.goto("/");
  await expect(page.getByRole("link", { name: /^Firme/ })).toBeVisible();
  await expect(page.locator("#splash")).toHaveCount(0);
  const frames = await seen(page);
  const shown = frames.filter(({ mark }) => mark);
  expect((shown.at(-1)?.at ?? 0) - (shown[0]?.at ?? 0)).toBeLessThan(1000);
});
