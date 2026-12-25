import type { Page } from "@playwright/test";
import { apart } from "./apart";
import { type Band, lead } from "./band";
import { button, DOUBLE_TAP, expect, load, playing, stored, test } from "./help";
import { bare, broken, cut, lyrics, SIZES } from "./looks";

let band: Band;
test.beforeEach(async ({ page, browser }) => {
  band = await lead(page, browser);
});
test.afterEach(() => band.stop());

/** Empieza a compartir. Devuelve el código con el que se entra. */
async function share(page: Page) {
  await page.getByRole("switch", { name: "Compartir por el wifi" }).click();
  return (await page.getByText(/^\d{4}$/).textContent()) as string;
}

const inside = (page: Page) => page.getByRole("heading", { name: "Ya estás adentro" });

test("cada músico ve en su celu lo que suena, y el director lo maneja", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("link", { name: /^Banda conectada/ }).click();
  const code = await share(page);
  await expect(page.getByRole("img", { name: "Código para escanear con la cámara" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Todavía no entró nadie" })).toBeVisible();

  const other = await band.follow({ code, name: "Dami" });
  await button(other, "Entrar").click();
  await expect(inside(other)).toBeVisible();
  await expect(page.getByRole("switch", { name: /^Dami/ })).toBeVisible();

  await page.getByRole("link", { name: "Inicio" }).click();
  await page.getByRole("link", { name: /^Modo pianista/ }).click();
  await expect(playing(other)).toHaveText("Intro");
  await load(page);
  await button(page, "Empezar").click();
  await expect(other.getByText(/^Compás \d+ de \d+$/)).toBeAttached({ timeout: 15_000 });
  await expect(playing(other)).toHaveText(await playing(page).innerText());
  // Pasan de compás a la vez: ni mirándolas juntas se nota.
  const gaps = (await apart(page, other, 9000)).map(({ seen }) => seen);
  console.log(`Diferencia entre las dos pantallas, en milisegundos: ${gaps.join(", ")}`);
  expect(gaps.length).toBeGreaterThan(1);
  expect(Math.max(...gaps.map(Math.abs))).toBeLessThan(100);

  // Quien mira no puede tocar nada.
  await expect(button(other, "Pausa")).toHaveCount(0);
  await expect(button(other, /^Coro/).first()).toBeDisabled();
  await expect(other.getByRole("status")).toHaveText(/^En vivo/);
  await button(other, "Mi pantalla").click();
  await button(other, "Pedir para manejar").click();
  // Las licencias también se leen ahí: esa página es la única que ve quien no tiene la app.
  await other.getByText("Las de todas las piezas").click();
  await expect(other.locator("pre").last()).toContainText("nosleep.js ");
  await other.getByText("La licencia (AGPL)").click();
  await expect(other.locator("pre").first()).toContainText("GNU AFFERO GENERAL PUBLIC LICENSE");
  await button(other, "Cerrar").click();

  // Se lo permiten desde la canción, sin dejar de tocar.
  await button(page, /En la cruz/).click();
  await button(page, /^Banda/).click();
  await page.getByRole("switch", { name: /^Dami/ }).click();
  await button(page, "Cerrar").click();
  await expect(button(other, "Pausa")).toBeVisible();
  await other.waitForTimeout(DOUBLE_TAP);
  await button(other, "Pausa").click();
  await expect(button(page, /^Seguir/)).toBeVisible();
  await expect(button(other, /^Seguir/)).toBeVisible();
});

test("se entra con el código, y si se corta vuelve sola", async ({ page }) => {
  await page.goto("/#banda");
  const code = await share(page);
  const other = await band.follow();
  const field = other.getByRole("textbox", { name: /código/ });
  await expect(button(other, "Entrar")).toBeDisabled();
  await field.fill(code === "0000" ? "1111" : "0000");
  await button(other, "Entrar").click();
  await expect(other.getByRole("alert")).toContainText("Ese código no es");
  await field.fill(code);
  await button(other, "Entrar").click();
  await expect(inside(other)).toBeVisible();

  // Se deja de compartir un rato.
  const sharing = page.getByRole("switch", { name: "Compartir por el wifi" });
  await sharing.click();
  await expect(
    other.getByRole("heading", { name: "No encuentro al equipo que dirige" }),
  ).toBeVisible();
  await sharing.click();
  await expect(inside(other)).toBeVisible();

  // En ese equipo la abren de nuevo: el link ya trae el código. Sigue una sola.
  const again = await other.context().newPage();
  await again.goto(other.url());
  await expect(again.getByRole("textbox", { name: /código/ })).toHaveCount(0);
  await button(again, "Entrar").click();
  await expect(inside(again)).toBeVisible();
  await expect(other.getByRole("alert")).toContainText("Lo abriste en otra pestaña");
  await expect(page.getByRole("heading", { name: "Hay 1 mirando" })).toBeVisible();

  // Con otro código salen todos.
  await button(page, "Cambiar el código").click();
  await expect(again.getByRole("alert")).toContainText("lo cambiaron");
  await expect(page.getByRole("heading", { name: "Todavía no entró nadie" })).toBeVisible();
});

test("lo que ve cada músico entra entero en su pantalla, también en un repertorio", async ({
  page,
}) => {
  const hymn = { song: "En la cruz", title: "En la cruz", note: "", pass: "go" };
  const pad = { what: "pad", key: "G", tempo: 72, beatsPerBar: 4, beatUnit: 4 };
  const note = "Habla el pastor. Entrar suave recién cuando termine de orar";
  const entries = [
    { id: "a", ...hymn },
    { id: "b", title: "Oración", note, pass: "wait", moment: pad },
    { id: "c", ...hymn },
  ];
  await stored(page, {
    canciones: [],
    repertorios: [{ ...{ id: "hoy", added: 1, name: "", date: "2031-01-05" }, entries }] as never,
  });
  await page.goto("/#banda");
  const code = await share(page);
  const [driver, watcher] = await Promise.all(
    ["Director", "Guitarra"].map(async (name) => {
      const other = await band.follow({ code, name });
      await button(other, "Entrar").click();
      await expect(inside(other)).toBeVisible();
      return other;
    }),
  );
  await page.getByRole("switch", { name: /^Director/ }).click();
  await page.goto("/#vivo/hoy");
  await load(page);

  const others = [driver, watcher] as [Page, Page];
  const sizes = async (look: (other: Page) => Promise<void>) => {
    for (const [width, height] of SIZES) {
      await Promise.all(
        others.map(async (other) => {
          await other.setViewportSize({ width, height });
          const whole = await other.evaluate(() => {
            const { scrollWidth, scrollHeight } = document.documentElement;
            return { width: scrollWidth, height: scrollHeight };
          });
          expect(whole).toEqual({ width, height });
          await expect.poll(() => cut(other)).toEqual([]);
          expect(await broken(other)).toEqual([]);
          for (const control of await other.locator("main button:visible").all()) {
            await expect(control).toBeInViewport({ ratio: 1 });
          }
          await look(other);
        }),
      );
    }
  };
  // El que maneja empieza la música desde su equipo, por el verso.
  const verse = driver?.getByRole("group", { name: "Partes de la canción" });
  await verse?.getByRole("button", { name: "Verso 1" }).click();
  await expect(button(page, "Empezar desde Verso 1")).toBeVisible();
  await sizes(async (other) => {
    const map = other.getByRole("group", { name: "Partes de la canción" });
    expect(await bare(map)).toBe(0);
    await expect.poll(() => lyrics(other)).toEqual({ whole: true, larger: false });
  });

  // Los acordes son de cada uno: con cejilla en el segundo traste, un D se toca como C.
  const chord = (other: Page, name: string) =>
    other.locator("main [data-columns]").getByText(name, { exact: true });
  await button(others[1], "Mi pantalla").click();
  const fret = others[1].getByRole("group", { name: "En qué traste va la cejilla" });
  await fret.getByRole("button", { name: "2" }).click();
  await button(others[1], "Cerrar").click();
  await expect(chord(others[1], "C").first()).toBeVisible();
  await expect(chord(others[1], "D")).toHaveCount(0);
  await expect(chord(others[0], "D").first()).toBeVisible();

  // Desde la lista se pasa al momento con el pad. A los dos les aparece solo.
  await button(others[0], /En la cruz/).click();
  await button(others[0], /^2 ?Oración/).click();
  for (const other of others) {
    await expect(other.getByRole("heading", { level: 1 })).toContainText("Oración");
  }
  await sizes(async (other) => {
    await expect(other.locator("main section").getByText(note)).toBeInViewport({ ratio: 1 });
    await expect(other.getByText("Suena el pad")).toBeInViewport({ ratio: 1 });
  });
});
