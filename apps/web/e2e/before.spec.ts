/** Antes de tocar: si está todo listo, lo dice; si falta algo, dice qué y cómo se arregla. */
import { button, expect, own, saved, test } from "./help";
import { heard, listen } from "./listen";

test("antes de tocar dice si las canciones están enteras, y se prueba cada lado", async ({
  page,
}) => {
  test.setTimeout(150_000);
  await listen(page);
  await own(page, "Firme");
  await page.getByRole("link", { name: "Antes de tocar" }).click();
  const title = page.getByRole("heading", { level: 1 });
  await expect(title).toHaveText(/Está todo listo|Se puede tocar/);
  await expect(page.getByText("La canción está entera")).toBeVisible();

  for (const [name, side, other] of [
    ["Izquierda", "left", "right"],
    ["Derecha", "right", "left"],
  ] as const) {
    await button(page, name).click();
    await expect.poll(async () => (await heard(page))[side]).toBeGreaterThan(0.05);
    expect((await heard(page))[other], `${name} se oye del otro lado`).toBeLessThan(0.001);
    // Que se vaya lo que quedó sonando de este lado.
    await expect.poll(async () => (await heard(page))[side], { timeout: 9000 }).toBeLessThan(0.001);
  }

  // El navegador borró una pista para hacer lugar, por ejemplo.
  const [lost] = Object.keys(await saved(page)).filter((name) => name.endsWith("-1.flac"));
  await page.evaluate(async (name) => {
    const root = await navigator.storage.getDirectory();
    await (await root.getDirectoryHandle("pistas")).removeEntry(name);
  }, lost as string);
  await page.goto("/#inicio");
  await page.getByRole("link", { name: "Antes de tocar" }).click();
  await expect(title).toHaveText("Falta algo para tocar");
  await expect(page.getByText("«Firme» perdió una pista")).toBeVisible();
});
