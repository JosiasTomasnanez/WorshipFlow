/** El afinador, con un micrófono de mentira que "oye" una guitarra. */
import { mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import settings from "../../../playwright.config";
import { wave } from "../src/voice/own";
import { button, expect, test } from "./help";

const RATE = 48_000;
/** La sexta, un quinto de semitono abajo, y después la quinta como tiene que estar. */
const [LOW, RIGHT] = [82.41 * 2 ** (-20 / 1200), 110];
const LASTS = 4;

/** Cuerdas pulsadas: la nota con las que siempre suenan arriba, y se va apagando. */
const plucks = Int16Array.from({ length: 2 * LASTS * RATE }, (_, at) => {
  const time = (at / RATE) % LASTS;
  const hertz = at < LASTS * RATE ? LOW : RIGHT;
  const sound = [1, 0.7, 0.4, 0.2].reduce(
    (sum, much, index) => sum + much * Math.sin(2 * Math.PI * hertz * (index + 1) * time),
    0,
  );
  return 6000 * Math.exp(-time / 2) * sound;
});

const folder = path.join(tmpdir(), `cuerdas-${process.pid}`);
mkdirSync(folder, { recursive: true });
const file = path.join(folder, "cuerdas.wav");
writeFileSync(file, Buffer.from(wave(plucks, RATE)));

const usual = settings.use?.launchOptions;
test.use({
  launchOptions: {
    ...usual,
    args: [
      ...(usual?.args ?? []),
      "--use-fake-ui-for-media-stream",
      "--use-fake-device-for-media-stream",
      `--use-file-for-fake-audio-capture=${file}`,
    ],
  },
});

test("el afinador dice qué cuerda es y para dónde va, y suelta el micrófono al salir", async ({
  page,
}) => {
  await page.goto("/#afinador");
  await button(page, "Empezar a afinar").click();
  const says = page.getByRole("status");
  const string = page.getByRole("list", { name: "Cuerdas" }).locator("[aria-current]");
  await expect(says).toHaveText("Está baja: ajustala", { timeout: 15_000 });
  await expect(string).toHaveText("E");
  await expect(says).toHaveText("Afinada", { timeout: 15_000 });
  await expect(string).toHaveText("A");
  await button(page, "Dejar de escuchar").click();
  await expect(button(page, "Empezar a afinar")).toBeVisible();
  await expect(says).toHaveText("");

  // Para otro instrumento, cualquier nota. Se acuerda de lo elegido.
  await button(page, "Otro").click();
  await page.reload();
  await expect(button(page, "Otro")).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("list", { name: "Cuerdas" })).toHaveCount(0);
});
