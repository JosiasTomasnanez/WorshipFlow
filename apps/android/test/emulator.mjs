/**
 * Usa la app instalada como la usaría una persona y revisa lo que un navegador de escritorio no puede
 * mostrar: que siga sonando con la pantalla bloqueada, que girar el celular no la reinicie, que «atrás»
 * no corte la música y que lo guardado siga ahí. Todo se prueba aunque algo falle, y al final se cuenta.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { _android } from "@playwright/test";

const APP = "app.worshipflow";
const PHOTOS = "test-results/android";
/** Dos toques más seguidos que esto son uno solo. */
const DOUBLE_TAP = 700;
mkdirSync(PHOTOS, { recursive: true });

const failures = [];
const errors = [];
let device;
let page;

const wait = (ms) => new Promise((done) => setTimeout(done, ms));
const shell = async (command) => (await device.shell(command)).toString().trim();
const button = (name) => page.getByRole("button", { name, exact: typeof name === "string" });
const photo = async (name) => writeFileSync(`${PHOTOS}/${name}.png`, await device.screenshot());

/**
 * Milisegundos de sonido que pierde en 12 segundos este celular simulado, sin placa de sonido, tocando
 * un tono solo. Medido como la app en «Probar este equipo»: lo que falte acá no es culpa de ella.
 */
const lostAnyway = () =>
  page.evaluate(async () => {
    const context = new AudioContext();
    const tone = new OscillatorNode(context);
    tone.connect(new GainNode(context, { gain: 0 })).connect(context.destination);
    tone.start();
    await context.resume();
    const lags = [];
    for (let second = 0; second < 13; second++) {
      let least = Number.POSITIVE_INFINITY;
      for (let look = 0; look < 40; look++) {
        await new Promise((done) => setTimeout(done, 25));
        least = Math.min(least, performance.now() - context.currentTime * 1000);
      }
      lags.push(least);
    }
    await context.close();
    let lost = 0;
    for (let second = 1; second < 12; second++) {
      const more = Math.min(...lags.slice(second)) - Math.min(...lags.slice(second - 1));
      if (more > 8) lost += more;
    }
    return Math.round(lost);
  });

function check(what, right, seen = "") {
  if (!right) failures.push(what);
  console.log(`${right ? "  bien" : "  MAL "}  ${what}${seen === "" ? "" : ` (${seen})`}`);
}

async function step(name, work) {
  console.log(`\n${name}`);
  try {
    await work();
  } catch (error) {
    check(name, false, String(error).split("\n").slice(0, 6).join(" | "));
    await photo(`error-${failures.length}`).catch(() => {});
  }
}

/** Se vuelve a conectar cada vez: así, con la pantalla bloqueada, nadie está mirando la página. */
async function connect() {
  [device] = await _android.devices();
  device.setDefaultTimeout(60_000);
  const view = await device.webView({ pkg: APP });
  page = await view.page();
  page.setDefaultTimeout(60_000);
  page.on("pageerror", (error) => errors.push(String(error)));
  page.on("console", (message) => message.type() === "error" && errors.push(message.text()));
}

async function open() {
  await shell(`am start -W -n ${APP}/.Main`);
  await connect();
}

/** Los segundos de la canción que muestra la pantalla. */
async function clock() {
  const text = await page
    .locator("header p")
    .filter({ hasText: /\d:\d\d\s*\// })
    .first()
    .innerText();
  const [, minutes, seconds] = /(\d+):(\d\d)\s*\//.exec(text) ?? [];
  return Number(minutes) * 60 + Number(seconds);
}

async function load() {
  await button("Cargar la canción").click();
  const from = Date.now();
  await button("Empezar").waitFor({ timeout: 240_000 });
  await wait(DOUBLE_TAP);
  return (Date.now() - from) / 1000;
}

const service = async () => {
  const text = await shell(`dumpsys activity services ${APP}`);
  return /isForeground=true/.test(text) ? (/types=(\S+)/.exec(text)?.[1] ?? "sí") : null;
};
/** La página sigue siendo la misma y no se volvió a cargar. */
const same = () => page.evaluate(() => globalThis.marca === "la de antes");

[device] = await _android.devices();
console.log(device.model(), "· Android", await shell("getprop ro.build.version.release"));
// Con la pantalla apagada no se puede tocar nada. Mientras suena, la app la deja prendida ella sola.
await shell("settings put system screen_off_timeout 1800000");

await step("Se instala y abre sola, sin internet", async () => {
  await shell("cmd connectivity airplane-mode enable");
  await open();
  await page.getByRole("link", { name: /Modo pianista/ }).waitFor();
  const agent = await page.evaluate(() => navigator.userAgent);
  console.log(`  ${/Chrome\/\S+/.exec(agent)?.[0]}`);
  check("la página conoce a la app", await page.evaluate(() => typeof shell.device() === "string"));
  const asked = await shell(`dumpsys package ${APP}`);
  check("no pide permiso de internet", !asked.includes("android.permission.INTERNET"));
  await photo("inicio");
});

await step("Probar este equipo", async () => {
  await page.goto("https://appassets.androidplatform.net/#prueba");
  await button("Empezar la prueba").click();
  await page.getByText("Ver todas las mediciones").click({ timeout: 300_000 });
  const report = await page.locator("pre").innerText();
  console.log(report.replace(/^/gm, "    "));
  console.log(`    Un tono solo, sin las pistas: ${await lostAnyway()} ms perdidos`);
  check("tocó las 16 pistas", report.includes("16 pistas: 12 s"));
  check("saltó diez veces", report.includes("Con 10 saltos"));
  check("el motor no se cayó", report.includes("Reinicios: 0. Pistas con error: 0"));
  await photo("prueba");
  await button("Compartir el resultado").click();
  await wait(3000);
  const top = await shell("dumpsys activity activities | grep -m1 topResumedActivity");
  check("compartir abre el menú del celular", /Chooser|Resolver|intentresolver/i.test(top), top);
  await shell("input keyevent BACK");
  await wait(1500);
});

// PROVISORIO: para elegir cuánto sonido se le deja preparado a la salida.
await step("Cuánto se pierde con cada salida", async () => {
  for (let round = 1; round <= 3; round++) {
    for (const hint of ["interactive", "playback", 0.05, 0.1]) {
      await page.goto("https://appassets.androidplatform.net/#inicio");
      await page.evaluate((hint) => {
        globalThis.Original ??= AudioContext;
        globalThis.AudioContext = class extends globalThis.Original {
          constructor(options) {
            super({ ...options, latencyHint: hint });
          }
        };
      }, hint);
      await page.goto("https://appassets.androidplatform.net/#prueba");
      await button("Empezar la prueba").click();
      await page.getByText("Ver todas las mediciones").click({ timeout: 300_000 });
      const report = await page.locator("pre").innerText();
      const [plain, jumps, delay] = [/^16 pistas.*$/m, /^Con 10 saltos.*$/m, /^Demora.*?ms/m].map(
        (line) => line.exec(report)?.[0],
      );
      console.log(`  ${round}. ${hint}: ${plain} | ${jumps} | ${delay}`);
    }
  }
  await page.reload();
});

await step("Tocar", async () => {
  await page.goto("https://appassets.androidplatform.net/#pianista");
  console.log(`  la canción se abrió en ${(await load()).toFixed(1)} s`);
  await page.evaluate(() => {
    globalThis.marca = "la de antes";
  });
  await button("Empezar").click();
  await page.getByText("Compás 2 de 4").waitFor();
  check("avisa que está sonando", (await service()) !== null, `tipo ${await service()}`);
  const windows = await shell(
    "dumpsys window | grep -iE 'mHoldScreen|keepScreenOn|KEEP_SCREEN_ON'",
  );
  const locks = await shell("dumpsys power | grep -E 'SCREEN_BRIGHT|WINDOW_MANAGER'");
  check("la pantalla queda prendida", /worshipflow|KEEP_SCREEN_ON/i.test(windows + locks));
  // El emulador trae un navegador de hace tiempo, como el de un celular que no se actualiza.
  const bare = await page
    .getByRole("group", { name: "Partes de la canción" })
    .getByRole("button")
    .evaluateAll((parts) => parts.filter((part) => !part.querySelector("path[d^=M]")).length);
  check("cada parte del mapa tiene su onda", bare === 0, `faltan ${bare}`);
  await photo("tocando");
});

await step("«Atrás» no corta la música", async () => {
  const from = await clock();
  for (let press = 0; press < 3; press++) {
    await shell("input keyevent BACK");
    await wait(300);
  }
  await wait(2000);
  check("sigue en la misma pantalla", await same());
  check("sigue sonando", (await clock()) > from, `${from} s → ${await clock()} s`);
});

await step("Girar, agrandar la letra y cambiar el tema no la reinician", async () => {
  await shell("settings put system accelerometer_rotation 0");
  await shell("settings put system user_rotation 1");
  await wait(2500);
  check("acostada sigue la misma página", await same());
  await photo("acostada");
  await shell("settings put system font_scale 1.3");
  await shell("cmd uimode night yes");
  await wait(2500);
  check("con otra letra y otro tema, también", await same());
  await photo("letra-grande");
  await shell("settings put system font_scale 1.0");
  await shell("settings put system user_rotation 0");
  await wait(2500);
  check("parada de nuevo, también", await same());
});

await step("Con la pantalla bloqueada sigue sonando", async () => {
  await button("Repetir").click();
  const cuts = () =>
    shell("dumpsys media.audio_flinger | grep -ciE 'underrun' || true").catch(() => "");
  const from = await clock();
  await device.close();
  const start = Date.now();
  [device] = await _android.devices();
  await shell("input keyevent SLEEP");
  await wait(6000);
  const asleep = await shell("dumpsys power | grep -m1 mWakefulness=");
  const playing = await shell("dumpsys audio | grep -E 'state:started' | head -3");
  await wait(9000);
  await shell("input keyevent WAKEUP");
  await shell("wm dismiss-keyguard");
  await wait(1500);
  check("la pantalla se apagó", /Asleep|Dozing/.test(asleep), asleep);
  check("el sistema la siguió escuchando", playing !== "", playing);
  await connect();
  const passed = (Date.now() - start) / 1000;
  console.log(
    `  pasaron ${passed.toFixed(0)} s; reloj ${from} → ${await clock()}; ${await cuts()}`,
  );
  check("no se volvió a cargar", await same());
  check("sigue tocando", await button("Pausa").isVisible());
  await photo("despierta");
});

await step("Con otra app adelante, también", async () => {
  await shell("input keyevent HOME");
  await wait(6000);
  const playing = await shell("dumpsys audio | grep -E 'state:started' | head -3");
  check("suena desde el fondo", playing !== "", playing);
  await shell(`am start -W -n ${APP}/.Main`);
  await wait(1500);
  check("al volver es la misma página", await same());
});

await step("Al salir no queda nada prendido", async () => {
  await button("Pausa").click();
  await wait(DOUBLE_TAP);
  await button("Volver al inicio").click();
  await page.getByRole("link", { name: /Modo pianista/ }).waitFor();
  await wait(2000);
  check("el aviso se fue", (await service()) === null);
  await shell("input keyevent BACK");
  await wait(1500);
  const top = await shell("dumpsys activity activities | grep -m1 topResumedActivity");
  check("«atrás» desde el inicio sale de la app", !top.includes(APP), top);
});

await step("Lo armado queda guardado", async () => {
  await open();
  await page.goto("https://appassets.androidplatform.net/#pianista");
  await load();
  await button("Orden").click();
  await wait(DOUBLE_TAP);
  await button("Partes").click();
  await button("Nombre").click();
  const field = page.getByRole("textbox");
  await field.click();
  await wait(4000);
  await photo("teclado");
  const seen = await field.evaluate((one) => {
    const { top, bottom } = one.getBoundingClientRect();
    return top >= 0 && bottom <= innerHeight;
  });
  check("con el teclado abierto se ve lo que se escribe", seen);
  await field.fill("Entrada");
  await shell("input keyevent ENTER");
  await page.getByRole("dialog").waitFor({ state: "hidden" });
  await wait(DOUBLE_TAP);
  await button("Listo").click();
  await button("Empezar").waitFor({ timeout: 240_000 });
  await page.getByText("Entrada").first().waitFor();
  // Enseguida, como quien termina y la cierra deslizándola.
  await device.close();
  [device] = await _android.devices();
  await shell(`am force-stop ${APP}`);
  await open();
  await page.goto("https://appassets.androidplatform.net/#pianista");
  await page.getByText("Entrada").first().waitFor();
  check("el nombre nuevo sigue después de cerrarla", true);
  const seconds = await load();
  check("las pistas también: abre rápido", seconds < 30, `${seconds.toFixed(1)} s`);
});

await step("Un enlace de afuera se abre afuera", async () => {
  await page.goto("https://appassets.androidplatform.net/#acerca");
  const link = page
    .getByRole("link")
    .filter({ hasText: /LibreTracks/ })
    .first();
  // La app queda atrás con el toque, y ya no contesta que lo recibió. Lo que vale es qué hay adelante.
  await link.click({ timeout: 10_000 }).catch(() => {});
  await wait(4000);
  const top = await shell("dumpsys activity activities | grep -m1 topResumedActivity");
  check("lo abre el navegador del celular", !top.includes(APP), top);
});

await step("Sin errores escondidos", async () => {
  check("la consola quedó limpia", errors.length === 0, errors.slice(0, 5).join(" | "));
  const crashes = await shell(`logcat -d -b crash | grep -c ${APP} || true`);
  check("la app no se cerró sola", crashes === "0", crashes);
});

await device.close();
console.log(
  failures.length ? `\nFallaron ${failures.length}: ${failures.join("; ")}` : "\nTodo bien.",
);
process.exit(failures.length ? 1 : 0);
