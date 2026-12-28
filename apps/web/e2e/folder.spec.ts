/** La carpeta de Drive. Google es simulado: contesta como dice su documentación, y se corta cuando se lo piden. */
import type { Page } from "@playwright/test";
import { button, expect, test } from "./help";
import { multitrack } from "./multitrack";

const GOOGLE = "https://www.googleapis.com/";
const FOLDER = "1AbCdEfGhIjKlMnOpQrStUvWxYz012345";
const KEY = `AIza${"x".repeat(35)}`;
const WRONG_KEY = `AIza${"y".repeat(35)}`;
const LINK = `https://drive.google.com/drive/folders/${FOLDER}?usp=sharing`;
const NAMES = ["Firme", "Digno", "Santo"].map(
  (name) => `${name} - Grupo de Prueba - D - 120bpm.zip`,
);
/** Lo que llega antes de que se corte la primera descarga. */
const CUT = 12_000_000;

/** Google, para esta página. Cuenta qué le pidieron, y se queda sin internet cuando llegan a bajar `lost`. */
async function drive(page: Page) {
  const { buffer } = await multitrack();
  const google = { offline: false, asked: [] as string[], lost: "" };
  // Que Google diga que no, o que no haya internet, el navegador lo anota como un error.
  page.removeAllListeners("console");
  page.on("console", (message) => {
    if (message.type() === "error" && !message.location().url.startsWith(GOOGLE)) {
      throw new Error(message.text());
    }
  });
  let cut = true;
  await page.route(`${GOOGLE}**`, async (route) => {
    const request = route.request();
    const { pathname, searchParams } = new URL(request.url());
    const headers = {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Headers": "range,x-goog-api-key",
      "Access-Control-Expose-Headers": "Content-Length",
    };
    if (google.offline) return route.abort("internetdisconnected");
    if (request.method() === "OPTIONS") return route.fulfill({ status: 200, headers });
    const { range = "", "x-goog-api-key": key } = request.headers();
    if (key === WRONG_KEY) {
      const json = { error: { code: 400, details: [{ reason: "API_KEY_INVALID" }] } };
      return route.fulfill({ status: 400, headers, json });
    }
    if (searchParams.get("alt") === "media") {
      const id = pathname.slice(pathname.lastIndexOf("/") + 1);
      google.asked.push(`${id} ${range}`.trim());
      if (id === google.lost) {
        google.offline = true;
        return route.abort("internetdisconnected");
      }
      const from = Number(/bytes=(\d+)-/.exec(range)?.[1] ?? 0);
      const body = buffer.subarray(from, cut ? CUT : undefined);
      cut = false;
      const length = { "Content-Length": `${buffer.length - from}` };
      return route.fulfill({ status: from ? 206 : 200, headers: { ...headers, ...length }, body });
    }
    if (pathname.endsWith(FOLDER)) {
      const json = { name: "Canciones", mimeType: "application/vnd.google-apps.folder" };
      return route.fulfill({ headers, json });
    }
    const files = NAMES.map((name, at) => ({
      ...{ id: `archivo-${at}`, name, mimeType: "application/zip" },
      ...{ size: `${buffer.length}`, md5Checksum: `suma-${at}` },
    }));
    return route.fulfill({ headers, json: { files } });
  });
  return google;
}

const link = (page: Page) => page.getByRole("textbox", { name: /^El enlace de la carpeta/ });

test("sin ninguna clave: se eligen los ZIP que bajó Drive, y no repite los que ya están", async ({
  page,
}) => {
  const { buffer } = await multitrack();
  const zip = (name: string) => ({ name, mimeType: "application/zip", buffer });
  await page.goto("/#cargar");
  await page.getByRole("link", { name: "De una carpeta de Drive" }).click();
  await expect(page.getByRole("listitem").first()).toContainText("Elegir en Drive");
  await expect(page.getByRole("textbox")).toHaveCount(0);
  const choose = async (names: string[]) => {
    const asked = page.waitForEvent("filechooser");
    await page.getByText("Elegir en Drive", { exact: true }).click();
    await (await asked).setFiles(names.map(zip));
  };
  await choose([NAMES[0] as string]);
  await expect(page.getByRole("textbox", { name: "Nombre de la canción" })).toBeVisible({
    timeout: 60_000,
  });
  await page.goto("/#carpeta");
  await choose(NAMES.slice(0, 2));
  await expect(page.getByRole("heading", { name: "Se cargó una canción" })).toBeVisible({
    timeout: 60_000,
  });
  await expect(page.getByText(/ya (la tenías|estaba)/i)).toBeVisible();
});

test("se conecta una carpeta de Drive, y trae solo las que faltan aunque se corte", async ({
  page,
  browser,
}) => {
  const google = await drive(page);
  await page.goto("/#cargar");
  await page.getByRole("link", { name: "De una carpeta de Drive" }).click();
  await button(page, /^Conectar/).click();
  await link(page).fill("https://drive.google.com/file/d/1AbCdEfGhIjKlMnOp/view");
  await expect(page.getByText("Ese es el enlace de un archivo")).toBeVisible();
  await expect(button(page, "Conectar")).toBeDisabled();
  await link(page).fill(LINK);
  const key = page.getByRole("textbox", { name: "La llave de Google" });
  // Si la app ya trae la suya, no hay nada que pedir.
  if (await key.isVisible()) {
    await key.fill(WRONG_KEY);
    await button(page, "Conectar").click();
    await expect(page.getByRole("alert")).toContainText("Google no acepta esa llave");
    await key.fill(KEY);
  }
  await button(page, "Conectar").click();

  await expect(page.getByRole("heading", { name: "Canciones" })).toBeVisible();
  await expect(page.getByRole("status")).toHaveText(/^Hay 3 canciones, y .* no está ninguna/);
  await page.getByText("Santo", { exact: true }).click();
  await expect(page.getByRole("checkbox", { name: /^Santo/ })).not.toBeChecked();
  await button(page, /^Traer 2 canciones, \d+ MB$/).click();
  await expect(page.getByText("Bajándola de la carpeta")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Se cargaron 2 canciones" })).toBeVisible({
    timeout: 60_000,
  });
  // La primera se cortó, y siguió desde ahí.
  expect(google.asked).toEqual(["archivo-1", `archivo-1 bytes=${CUT}-`, "archivo-0"]);
  await button(page, "Volver a la carpeta").click();
  await expect(page.getByRole("status")).toHaveText(/En este equipo falta una/);
  await expect(page.getByRole("checkbox")).toHaveCount(1);

  // El inicio avisa que hay algo para traer.
  await page.goto("/#inicio");
  await expect(page.getByRole("link", { name: "Carpeta de Drive 1 nueva" })).toBeVisible();
  await page.getByRole("link", { name: "Carpeta de Drive" }).click();

  // Otro equipo se conecta con la invitación, sin escribir nada.
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await button(page, "Conectar otro equipo").click();
  await expect(page.getByText("Se copió la invitación")).toBeVisible();
  const invited = await page.evaluate(() => navigator.clipboard.readText());
  const other = await (await browser.newContext()).newPage();
  await drive(other);
  await other.goto(/http\S+/.exec(invited)?.[0] ?? "");
  await expect(other.getByRole("heading", { name: /«Canciones»/ })).toBeVisible();
  await button(other, "Conectarla").click();
  await expect(other.getByRole("checkbox")).toHaveCount(3);
  await other.context().close();

  // Sin internet lo dice, y lo que ya se trajo está.
  google.offline = true;
  await page.reload();
  await expect(page.getByRole("alert")).toContainText("No hay internet", { timeout: 10_000 });
  google.offline = false;
  await button(page, "Probar de nuevo").click();
  await expect(page.getByRole("checkbox")).toHaveCount(1);
  await button(page, "Desconectarla").click();
  await page.getByRole("dialog").getByRole("button", { name: "Desconectarla" }).click();
  await expect(button(page, /^Conectar/)).toBeVisible();
  await page.goto("/#inicio");
  await expect(page.getByRole("link", { name: /^Digno/ })).toBeVisible();
});

test("si se corta internet a mitad de camino, lo que ya llegó queda y se puede seguir", async ({
  page,
}) => {
  const google = await drive(page);
  await page.addInitScript((folder) => localStorage.setItem("carpeta", JSON.stringify(folder)), {
    id: FOLDER,
    resource: "",
    key: KEY,
    name: "Canciones",
  });
  google.lost = "archivo-0";
  await page.goto("/#carpeta");
  await button(page, /^Traer 3 canciones/).click();
  // Insiste un rato antes de darse por vencida.
  await expect(page.getByText("Se cortó internet")).toBeVisible({ timeout: 60_000 });
  await expect(page.getByRole("heading", { name: "Se cargó una canción" })).toBeVisible();
  google.offline = false;
  google.lost = "";
  await button(page, "Volver a la carpeta").click();
  await expect(page.getByRole("checkbox")).toHaveCount(2);
});
