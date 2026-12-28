import { expect, SONG, stored, test } from "./help";
import { spilled } from "./looks";

const LONG = "Digno de toda la gloria y la adoración por los siglos (En vivo desde el estadio)";
/** Sin un solo lugar para cortarlo. */
const GLUED = "Supercalifragilisticoespialidosamente_version_final_definitiva_2026";

const song = (id: string, title: string) => ({
  ...{ ...SONG, id, title, credits: title, tags: [LONG.slice(0, 30)] },
  tracks: [LONG, GLUED].map((name, index) => ({
    ...{ ...SONG.tracks[0], id: `${index}`, file: `${id}-${index}` },
    name,
  })),
  parts: [
    { bar: 0, name: LONG, kind: "verse", early: 0 },
    { bar: 4, name: GLUED, kind: "chorus", early: 0 },
  ],
  // La indicación más larga que se puede escribir, y una sin dónde cortarla.
  order: [
    { part: 0, hint: LONG.slice(0, 40).trim() },
    { part: 1, hint: GLUED.slice(0, 40) },
  ],
});
/** Vino entera, y se está separando: su aviso está en el inicio. */
const WHOLE = {
  ...song("entera", LONG),
  tracks: [{ ...SONG.tracks[0], id: "1", file: "entera-1", name: LONG, kind: "reference" }],
};
const setlist = {
  ...{ id: "lista", added: 2, name: LONG, date: "2099-12-27" },
  entries: [
    { id: "1", song: "larga", title: LONG, note: LONG, pass: "go" },
    { id: "2", song: "pegada", title: GLUED, note: GLUED, pass: "wait" },
  ],
};
const SCREENS = [
  ...["inicio", "repertorios", "repertorio/lista", "vivo/lista", "antes/lista", "copia"],
  ...["afinador", "carpeta", "voz"],
  ...["cargar", "cargar/repertorio/lista", "medley/nuevo", "salidas", "avisos"],
  ...["ajustar/entera", "separar/entera"],
  ...["larga", "pegada"].flatMap((id) =>
    ["ajustar", "partes", "tocar", "ensayar"].map((screen) => `${screen}/${id}`),
  ),
];

test("con nombres larguísimos nada se sale de la pantalla", async ({ page }) => {
  test.setTimeout(90_000);
  await stored(page, {
    canciones: [song("larga", LONG), song("pegada", GLUED), WHOLE],
    repertorios: [setlist],
    voz: [],
  });
  await page.evaluate(
    (title) => localStorage.setItem("separando", JSON.stringify([{ id: "entera", title }])),
    LONG,
  );
  await page.evaluate(
    (notes) => {
      for (const id of ["larga", "pegada"]) {
        localStorage.setItem(`mis notas ${id}`, JSON.stringify(notes));
      }
    },
    { [LONG]: GLUED.slice(0, 60), [GLUED]: LONG.slice(0, 60) },
  );
  await page.goto("/");
  await expect(page.getByRole("list", { name: "Separando" })).toBeVisible();
  for (const width of [320, 390, 768]) {
    await page.setViewportSize({ width, height: 800 });
    for (const screen of SCREENS) {
      await page.goto(`/#${screen}`);
      // Mientras pasa de una a otra están las dos, y la que sale se corre.
      await page.waitForTimeout(300);
      await expect(page.locator("main")).toBeVisible();
      expect(await spilled(page), `${screen}, a ${width}`).toEqual([]);
    }
  }
});
