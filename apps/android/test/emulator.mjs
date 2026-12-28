/**
 * Usa la app instalada como la usaría una persona y revisa lo que un navegador de escritorio no puede
 * mostrar: que siga sonando con la pantalla bloqueada, que girar el celular no la reinicie, que «atrás»
 * no corte la música y que lo guardado siga ahí. Todo se prueba aunque algo falle, y al final se cuenta.
 */
import { execFileSync } from "node:child_process";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { _android, chromium } from "@playwright/test";
import { apart } from "../../web/e2e/apart.ts";
import { full, multitrack, whole } from "../../web/e2e/multitrack.ts";
import { SHEET } from "../../web/e2e/sheet.ts";
import { startDesk } from "./desk.ts";

const APP = "app.worshipflow";
const PAGE = "https://appassets.androidplatform.net/";
const PHOTOS = "test-results/android";
/** Dos toques más seguidos que esto son uno solo. */
const DOUBLE_TAP = 700;
/** Lo único que le pide al celular. Uno más es algo que hay que explicarle a quien la instala. */
const PERMISSIONS = [
  ...[
    "ACCESS_NETWORK_STATE",
    "CAMERA",
    "FOREGROUND_SERVICE",
    "FOREGROUND_SERVICE_DATA_SYNC",
    "FOREGROUND_SERVICE_MEDIA_PLAYBACK",
  ],
  ...["FOREGROUND_SERVICE_MEDIA_PROCESSING", "INTERNET", "MODIFY_AUDIO_SETTINGS", "RECORD_AUDIO"],
  "WAKE_LOCK",
];
mkdirSync(PHOTOS, { recursive: true });

const failures = [];
const errors = [];
let device;
let page;

const wait = (ms) => new Promise((done) => setTimeout(done, ms));
const shell = async (command) => (await device.shell(command)).toString().trim();
const button = (name) => page.getByRole("button", { name, exact: typeof name === "string" });
/** Borra la canción que se está ajustando. Lo que aparece abajo del dedo espera a que se lo lea. */
const remove = async () => {
  await button("Borrar la canción").click();
  await wait(DOUBLE_TAP);
  await button("Borrar").click();
};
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

/**
 * Por qué puede faltar sonido: cuánto fue a buscar Android y la app no tenía listo («Underruns», en muestras), y
 * qué ocupa al celular mientras tanto. El simulado de GitHub anda al 97 % solo con lo suyo, y ahí el sonido de la
 * app usa un 7 % de un núcleo: por eso lo que se pierde se anota y no se exige.
 */
const busy = async () => {
  const top = (await shell("top -H -b -n 2 -d 8 -m 14")).split("\n");
  const sound = (await shell("dumpsys media.audio_flinger")).split("\n");
  const last = top.findLastIndex((line) => line.startsWith("Threads:"));
  const track = sound.filter((line) => / Underruns | yes +\d+ +\d+ /.test(line));
  return [...top.slice(Math.max(0, last)), ...track].join("\n");
};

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
    // Lo que falló puede haber cerrado la conexión con el celular.
    [device] = await _android.devices();
    await photo(`error-${failures.length}`).catch(() => {});
    // El que sigue empieza de cero: con una canción a medio tocar, la app no deja ir a otra pantalla.
    await shell(`am force-stop ${APP}`);
    await open().catch(() => {});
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

/**
 * Saca el modo avión y espera al wifi. Mientras se conecta, el celular no llega a ningún lado: la app prueba de
 * nuevo sola, pero queda anotado como un error.
 */
async function wifi() {
  await shell("cmd connectivity airplane-mode disable");
  for (let times = 0; times < 60; times++) {
    if (/Wifi is connected to/i.test(await shell("cmd wifi status"))) return;
    await wait(500);
  }
  console.log("    El wifi no se conectó.");
}

async function open() {
  await shell(`am start -W -n ${APP}/.Main`);
  await connect();
}

/** Toca algo de otra app, buscándolo por lo que dice. Con `hold`, lo mantiene apretado tantos milisegundos. */
async function tap(text, patience = 15_000, hold = 0) {
  const until = Date.now() + patience;
  // Un botón puede decir «Save» y mostrarse «SAVE».
  const wanted = text.toLowerCase();
  while (Date.now() < until) {
    const screen = await shell(
      "uiautomator dump /sdcard/pantalla.xml >/dev/null 2>&1; cat /sdcard/pantalla.xml",
    );
    const found = screen
      .match(/<node [^>]*>/g)
      ?.find((one) =>
        ["text", "content-desc"].some((which) =>
          one.toLowerCase().includes(`${which}="${wanted}"`),
        ),
      );
    const edges = found
      ?.match(/bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/)
      ?.slice(1)
      .map(Number);
    if (edges) {
      const [left, top, right, bottom] = edges;
      const spot = `${(left + right) >> 1} ${(top + bottom) >> 1}`;
      await shell(hold ? `input swipe ${spot} ${spot} ${hold}` : `input tap ${spot}`);
      return true;
    }
    await wait(1000);
  }
  return false;
}

/**
 * Toca algo de la página con el dedo de Android, que se apoya y se levanta. Los demás toques los manda la prueba como
 * si fueran de un mouse: su clic va siempre a donde se apoyó, y el de un dedo, a lo que haya ahí cuando se levanta.
 */
async function touch(control) {
  const screen = await shell(
    "uiautomator dump /sdcard/pantalla.xml >/dev/null 2>&1; cat /sdcard/pantalla.xml",
  );
  const view = screen.match(/<node [^>]*class="android\.webkit\.WebView"[^>]*>/)?.[0] ?? "";
  const edges = /bounds="\[(\d+),(\d+)\]\[(\d+),/.exec(view)?.slice(1).map(Number);
  if (!edges) throw new Error("no se encontró dónde está la página");
  const [left, top, right] = edges;
  const scale = (right - left) / (await page.evaluate(() => innerWidth));
  await control.scrollIntoViewIfNeeded();
  const { x, y, width, height } = await control.boundingBox();
  const spot = `${Math.round(left + (x + width / 2) * scale)} ${Math.round(top + (y + height / 2) * scale)}`;
  await shell(`input swipe ${spot} ${spot} 90`);
  await wait(1200);
}
const inFront = () => shell("dumpsys activity activities | grep -m1 topResumedActivity");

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

/** Con «atrás», hasta volver a la app: la primera vez puede cerrar solo el teclado. */
async function comeBack() {
  for (let times = 0; times < 4 && !(await inFront()).includes(APP); times++) {
    await shell("input keyevent BACK");
    await wait(1500);
  }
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
  const [, asked = ""] =
    /requested permissions:(.*?)install permissions:/s.exec(
      await shell(`dumpsys package ${APP}`),
    ) ?? [];
  const all = [...asked.matchAll(/permission\.(\w+)/g)].map(([, name]) => name).sort();
  check("pide solo los permisos que usa", all.join() === PERMISSIONS.join(), all.join(", "));
  await photo("inicio");
});

await step("La entrada con el logo", async () => {
  await shell(`am force-stop ${APP}`);
  const started = await shell(`am start -W -n ${APP}/.Main`);
  // Es lo que tarda en dibujar algo la página: hasta ahí Android muestra el logo quieto, y no la pantalla vacía.
  const took = Number(/TotalTime: (\d+)/.exec(started)?.[1]);
  await photo("entrada");
  await connect();
  await page.locator("html[data-opening=done]").waitFor();
  const painted = await page.evaluate(() => {
    const [first] = performance.getEntriesByName("first-contentful-paint");
    return { first: Math.round(first?.startTime ?? -1), left: document.querySelector("#splash") };
  });
  check("se va sola", painted.left === null);
  // El simulado es lento: cuánto tardó se anota, y se exige solo que no se trabe.
  check("no se traba", took > 0 && took < 15_000, `${took} ms; la página, ${painted.first}`);
});

await step("Probar este equipo", async () => {
  await page.goto(`${PAGE}#prueba`);
  await button("Empezar la prueba").click();
  await page.getByText("Tocando 16 pistas a la vez").waitFor({ timeout: 240_000 });
  console.log(await busy());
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
  const top = await inFront();
  check("compartir abre el menú del celular", /Chooser|Resolver|intentresolver/i.test(top), top);
  await shell("input keyevent BACK");
  await wait(1500);
});

const song = await multitrack();
const listed = () => page.getByRole("link", { name: /^Firme/ }).waitFor();

await step("Cargar una canción del celular", async () => {
  await device.push(song.buffer, `/sdcard/Download/${song.name}`);
  await page.goto(`${PAGE}#cargar`);
  const choose = page.getByText("Elegir archivos");
  await choose.click();
  await wait(3000);
  check("se abre el explorador del celular", /documentsui/i.test(await inFront()), await inFront());
  await photo("explorador");
  // Salir sin elegir nada no puede dejar el botón muerto.
  await shell("input keyevent BACK");
  await wait(1500);
  await choose.click();
  if (!(await tap(song.name, 8000))) {
    await tap("Show roots");
    await tap("Downloads");
    check("la canción está para elegir", await tap(song.name));
  }
  const from = Date.now();
  const field = page.getByRole("textbox", { name: "Nombre de la canción" });
  await field.waitFor({ timeout: 240_000 });
  check("la reconoce", (await field.inputValue()) === "Firme", `${(Date.now() - from) / 1000} s`);
  await photo("cargada");
  await page.getByRole("link", { name: "Tocar", exact: true }).click();
  await load();
  await button("Empezar").click();
  await page.getByText("Compás 3 de 4").waitFor();
  check("suena", true);
  await photo("tocando-propia");
  await button("Pausa").click();
  await wait(DOUBLE_TAP);
});

await step("Tocarla en otro tono", async () => {
  // Si hubo cortes, el nombre lleva un aviso al lado.
  await button(/^Firme/).click();
  await button("Cambiar el tono o el tempo").click();
  await button("C").click();
  // Lo que se ve recién abierto puede ser un dibujo a medio hacer del celular simulado.
  await wait(1500);
  await photo("elegir-tono");
  await button("Listo").click();
  const from = Date.now();
  await button("Empezar").waitFor({ timeout: 240_000 });
  console.log(`  preparó el otro tono en ${(Date.now() - from) / 1000} s`);
  await wait(DOUBLE_TAP);
  await button("Empezar").click();
  await page.getByText("Compás 3 de 4").waitFor();
  check("suena en otro tono", true);
  await photo("otro-tono");
  await button("Pausa").click();
  await wait(DOUBLE_TAP);
  await button("Volver al inicio").click();
  await listed();
});

await step("Cargar varias juntas, sin repetir la que ya está", async () => {
  const other = song.name.replace("Firme", "Santo");
  await device.push(song.buffer, `/sdcard/Download/${other}`);
  await page.goto(`${PAGE}#cargar`);
  await page.getByText("Elegir archivos").click();
  await wait(3000);
  // Como en una carpeta de Drive: se mantiene apretada una, y se tocan las demás.
  if (!(await tap(other, 8000, 1200))) {
    await tap("Show roots");
    await tap("Downloads");
    await tap(other, 15_000, 1200);
  }
  await wait(1000);
  await tap(song.name);
  await wait(1000);
  await photo("varias");
  check("se eligen las dos", (await tap("Select", 5000)) || (await tap("Open", 5000)));
  await page.getByText("Se cargó una canción").waitFor({ timeout: 240_000 });
  check("saltea la que ya estaba", await page.getByText("ya estaba en este equipo").isVisible());
  await photo("varias-listas");
  // Queda solo la primera, que es la que usan los pasos que siguen.
  await page.getByRole("link", { name: /^Santo/ }).click();
  await remove();
  await listed();
});

await step("Una canción del tamaño de las que se compran", async () => {
  const big = await full();
  // Por acá y no con `device.push`: son 700 MB.
  const here = `${tmpdir()}/${big.name}`;
  writeFileSync(here, big.buffer);
  execFileSync("adb", ["push", here, "/sdcard/Download/"]);
  rmSync(here);
  await page.goto(`${PAGE}#cargar`);
  await page.getByText("Elegir archivos").click();
  if (!(await tap(big.name, 8000))) {
    await tap("Show roots");
    await tap("Downloads");
    await tap(big.name);
  }
  // Un celu común tiene 3 o 4 GB para todo: si la app se lleva mucho, Android la cierra.
  const most = { app: 0, free: Number.POSITIVE_INFINITY };
  const measure = async () => {
    const used = await shell("ps -A -o RSS,NAME | grep -E 'worshipflow|webview'");
    const total = used.split("\n").reduce((sum, line) => sum + (Number.parseInt(line, 10) || 0), 0);
    const [, free] = /MemAvailable:\s+(\d+)/.exec(await shell("cat /proc/meminfo")) ?? [];
    most.app = Math.max(most.app, Math.round(total / 1024));
    most.free = Math.min(most.free, Math.round(Number(free) / 1024));
  };
  const from = Date.now();
  let ready = false;
  const field = page.getByRole("textbox", { name: "Nombre de la canción" });
  const waiting = field.waitFor({ timeout: 600_000 }).finally(() => {
    ready = true;
  });
  for (let times = 0; !ready; times++) {
    await measure();
    if (times === 4) await photo("cargando-grande");
    await wait(2000);
  }
  await waiting;
  const took = `${(Date.now() - from) / 1000} s, ${most.app} MB de memoria, quedaron ${most.free}`;
  check("la reconoce", (await field.inputValue()) === "Grande", took);
  check("con las 16 pistas", await page.getByText("16 pistas").isVisible());
  await photo("cargada-grande");

  await page.getByRole("link", { name: "Tocar", exact: true }).click();
  console.log(`  la canción se abrió en ${(await load()).toFixed(1)} s`);
  await button("Empezar").click();
  // Con saltos, que es cuando hay que leer de golpe todas las pistas.
  for (let times = 0; times < 5; times++) {
    await wait(5000);
    await page.keyboard.press("ArrowRight");
  }
  await wait(5000);
  await measure();
  await button("Pausa").click();
  await wait(1000);
  const cuts = JSON.parse(await page.evaluate(() => shell.getItem("cortes")));
  check("llega a leer todas las pistas", cuts.tracks === 0, `${JSON.stringify(cuts)}`);
  await photo("tocando-grande");
  await button("Volver al inicio").click();
  await page.getByRole("link", { name: "Ajustar Grande" }).click();
  await remove();
  await listed();
  await shell(`rm "/sdcard/Download/${big.name}"`);
});

await step("Separar una que vino entera", async () => {
  await page.goto(`${PAGE}#cargar`);
  await page.getByLabel("Elegir archivos").setInputFiles(whole("Entera"));
  await page.getByRole("link", { name: "Separar los instrumentos" }).click({ timeout: 240_000 });
  await button("Separarla").click();
  const from = Date.now();
  await wait(4000);
  await photo("separando");
  check("avisa que está trabajando", (await service()) !== null, `tipo ${await service()}`);
  // Con otra app adelante no se queda esperando. Lo que dice la barra es cuánto escuchó, de 0 a 1.
  const heard = () =>
    page.evaluate(() => {
      const bar = document.querySelector('main [style*="scaleX"]');
      return Number(/scaleX\((.+?)\)/.exec(bar?.getAttribute("style") ?? "")?.[1] ?? 1);
    });
  const seen = await heard();
  await shell("input keyevent HOME");
  await wait(25_000);
  const away = await inFront();
  await shell(`am start -W -n ${APP}/.Main`);
  await wait(1500);
  const now = await heard();
  // En el segundo y medio que estuvo a la vista no llega a avanzar tanto.
  check(
    "sigue con otra app adelante",
    !away.includes(APP) && now > seen + 0.04,
    `${seen.toFixed(2)} → ${now.toFixed(2)}`,
  );
  // No tiene quien cante, así que quedan tres.
  await page.getByText("3 pistas").waitFor({ timeout: 900_000 });
  check("queda en sus pistas", true, `${(Date.now() - from) / 1000} s`);
  await wait(1500);
  check("al terminar el aviso se va", (await service()) === null);
  await photo("separada");
  await remove();
  await listed();
});

await step("Antes de tocar", async () => {
  const sound = await page.evaluate(() => shell.sound());
  check("dice el volumen y por dónde sale", /^\d+ \w+ (quiet|loud)$/.test(sound), sound);
  await page.goto(`${PAGE}#antes`);
  await page.getByText("La canción está entera").waitFor();
  await photo("antes-de-tocar");
});

await step("Un teclado MIDI", async () => {
  // No hay ninguno enchufado: alcanza con que el celular deje usarlos.
  await page.goto(`${PAGE}#pedales`);
  await button("Conectarlo").click();
  const text = page.getByRole("region", { name: "Teclado MIDI" }).getByRole("status");
  await wait(3000);
  const answer = await text.innerText();
  check("el celular deja usarlos", /ninguno enchufado|Conectado/.test(answer), answer);
  await photo("pedales");
  await page.goto(`${PAGE}#inicio`);
  await listed();
});

await step("Grabar la voz guía", async () => {
  await page.goto(`${PAGE}#voz`);
  await button("Grabar Coro").click();
  // La pregunta es de Android, y depende de la versión cómo se llama el botón.
  const allowed =
    (await tap("While using the app", 15_000)) ||
    (await tap("Allow", 5000)) ||
    (await tap("OK", 3000));
  check("Android pregunta si puede usar el micrófono", allowed);
  await wait(2000);
  await photo("voz-guia");
  // No hay nadie que hable: alcanza con que quede escuchando.
  check("y la app escucha", await page.getByRole("region", { name: "Grabando" }).isVisible());
  await button("Terminar").click();
  await page.goto(`${PAGE}#inicio`);
  await listed();
});

await step("Conectar una carpeta de Drive", async () => {
  // Que Google diga que no, o que no haya internet, el navegador lo anota como un error de la página.
  const before = errors.length;
  await page.goto(`${PAGE}#carpeta`);
  await photo("drive");
  await button(/^Conectar/).click();
  const [link, key] = [/^El enlace de la carpeta/, "La llave de Google"].map((name) =>
    page.getByRole("textbox", { name }),
  );
  await link.fill("https://drive.google.com/drive/folders/1AbCdEfGhIjKlMnOpQrStUvWxYz012345");
  await key.fill(`AIza${"x".repeat(35)}`);
  await button("Conectar").click();
  const answer = page.getByRole("alert");
  await answer.waitFor({ timeout: 60_000 });
  const offline = await answer.innerText();
  check("en modo avión dice que no hay internet", offline.includes("No hay internet"), offline);

  // Con una llave inventada, que Google diga que no sirve prueba que hasta ahí se llega.
  await shell("cmd connectivity airplane-mode disable");
  let said = "";
  for (let times = 0; times < 6 && !said.includes("no acepta esa llave"); times++) {
    await wait(5000);
    await button("Conectar").click();
    await button("Conectar").and(page.locator(":enabled")).waitFor({ timeout: 60_000 });
    said = await answer.innerText({ timeout: 5000 }).catch(() => "");
  }
  await photo("carpeta");
  check("Google contesta desde la app", said.includes("no acepta esa llave"), said);
  // Lo demás de internet sigue cerrado, aunque la página lo pida.
  const others = await page.evaluate(() =>
    fetch("https://github.com/", { mode: "no-cors" }).then(
      () => "salió",
      () => "no salió",
    ),
  );
  check("y a otro lado no puede ir", others === "no salió", others);
  await shell("cmd connectivity airplane-mode enable");
  errors.length = before;
  await page.goto(`${PAGE}#inicio`);
  await listed();
});

await step("Llevar una canción a otro equipo, en un archivo", async () => {
  const copy = "Firme (WorshipFlow).zip";
  await page.getByRole("link", { name: "Ajustar Firme" }).click();
  await button("Llevarla a otro equipo").click();
  const save = button(/^Guardar el archivo/);
  await save.click();
  await wait(3000);
  check("pregunta dónde guardarla", /documentsui/i.test(await inFront()), await inFront());
  await photo("guardar-copia");
  // Arrepentirse no puede dejar el botón muerto.
  await comeBack();
  await page.getByText("No se guardó").waitFor();
  await save.click();
  await wait(3000);
  const kept = page.getByText("quedó guardado donde elegiste");
  const saved = () =>
    kept.waitFor({ timeout: 10_000 }).then(
      () => true,
      () => false,
    );
  await tap("Save");
  if (!(await saved())) {
    await tap("Show roots");
    await tap("Downloads");
    await tap("Save");
  }
  check("se guarda en el celular", await saved());
  await photo("copia-guardada");
  console.log(`    ${await shell(`ls -l "/sdcard/Download/${copy}"`)}`);

  // Sin ella en el celular, vuelve entera desde el archivo: la app revisa cada pista antes de darla por buena.
  await button("Listo").click();
  await remove();
  await page.getByRole("link", { name: /Modo pianista/ }).waitFor();
  await page.goto(`${PAGE}#cargar`);
  await page.getByText("Elegir archivos").click();
  await wait(3000);
  if (!(await tap(copy, 8000))) {
    await tap("Show roots");
    await tap("Downloads");
    await tap(copy);
  }
  const field = page.getByRole("textbox", { name: "Nombre de la canción" });
  await field.waitFor({ timeout: 120_000 });
  check("vuelve desde el archivo", (await field.inputValue()) === "Firme");
  await photo("copia-traida");
  await page.goto(`${PAGE}#inicio`);
  await listed();

  // Como cuando la tocan en WhatsApp: la abre otra app, que le presta el archivo.
  await shell("input keyevent HOME");
  const files = "content://media/external/file";
  const query = `content query --uri ${files} --projection _id --where "_display_name='${copy}'"`;
  const [, id] = /_id=(\d+)/.exec(await shell(query)) ?? [];
  const view = "am start -W -a android.intent.action.VIEW -t application/zip";
  console.log(
    `    ${(await shell(`${view} --grant-read-uri-permission -d ${files}/${id} ${APP}/.Main`)).replace(/\s+/g, " ")}`,
  );
  await page.getByRole("heading", { name: "Llegó un archivo" }).waitFor();
  check("se abre desde otra app", await page.getByText(copy).isVisible());
  await photo("copia-recibida");
  await page.getByText("Cargar", { exact: true }).click();
  await field.waitFor({ timeout: 120_000 });
  check("y se carga sin volver a buscarlo", (await field.inputValue()) === "Firme");
  await page.goto(`${PAGE}#inicio`);
  await listed();
});

await step("Armar una canción sin las pistas, con la letra y los acordes", async () => {
  await page.goto(`${PAGE}#armar/nueva`);
  await page.getByRole("textbox", { name: "Letra y acordes" }).fill(SHEET);
  await button("Seguir").click();
  await photo("armar");
  await button("Armar la canción").click();
  const from = Date.now();
  const play = page.getByRole("link", { name: "Tocar", exact: true });
  await wait(4000);
  await photo("armando");
  await play.waitFor({ timeout: 300_000 });
  const seconds = (Date.now() - from) / 1000;
  const [, minutes, rest] = /Dura (\d+):(\d\d)/.exec(await page.locator("main").innerText()) ?? [];
  const length = Number(minutes) * 60 + Number(rest);
  // Se anota y no se exige: el simulado de GitHub anda mucho más lento que un celular.
  check("la banda la toca", length > 30, `${length} s de música en ${seconds.toFixed(0)} s`);
  await wait(1500);
  await photo("armada");
  await play.click();
  await load();
  await button("Empezar").click();
  await page.getByText("Compás 3 de 4").waitFor();
  check("suena", true);
  await photo("tocando-armada");
  await button("Pausa").click();
  await wait(DOUBLE_TAP);
  await button("Volver al inicio").click();
  await page.getByRole("link", { name: /^Barrilete/ }).waitFor();
});

await step("Poner otra versión encima no borra las canciones", async () => {
  await device.close();
  [device] = await _android.devices();
  await device.installApk("apps/android/build/worshipflow.apk");
  await open();
  await listed();
  await page.getByRole("link", { name: /^Barrilete/ }).waitFor();
  check("siguen en la lista", true);
});

await step("Tocar", async () => {
  await page.goto(`${PAGE}#pianista`);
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
  await listed();
  await wait(2000);
  check("el aviso se fue", (await service()) === null);
  await shell("input keyevent BACK");
  await wait(1500);
  const top = await inFront();
  check("«atrás» desde el inicio sale de la app", !top.includes(APP), top);
});

await step("Un repertorio se arma y se toca de corrido", async () => {
  await open();
  await page.getByRole("link", { name: /^Armar un repertorio/ }).click();
  await button("Agregar canciones").click();
  await button(/^Firme/).click();
  await button(/^En la cruz/).click();
  await button("Agregar 2 canciones").click();
  await page.getByLabel("Día").click();
  check("el día abre el almanaque del celular", await tap("Cancel", 10_000));
  const rows = page.getByRole("list", { name: "Repertorio" }).getByRole("listitem");
  await rows.first().getByRole("button").last().click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: /^Sigue sola/ })
    .click();
  await photo("repertorio");
  await page.getByRole("link", { name: "Tocar", exact: true }).click();
  await load();
  // Desde la última parte, para no esperar toda la canción.
  await button("Parte 4").click();
  // El botón dice también desde dónde, y puede tardar en cambiar.
  await button(/^Empezar/).click();
  const title = page.getByRole("heading", { level: 1 });
  await title.filter({ hasText: "En la cruz" }).waitFor({ timeout: 120_000 });
  await page.getByText("Compás 2 de 4").waitFor();
  check("pasa sola a la que sigue", true);
  await photo("repertorio-tocando");
  await button("Pausa").click();
  await wait(DOUBLE_TAP);
  // Con una canción por la mitad, la app no se va a otra pantalla si no se lo piden con la flecha.
  await button("Volver al inicio").click();
  await listed();
});

/** Un puerto de esta computadora que llega a ese otro del celular, como si fuera otro equipo del wifi. */
const reach = (port) =>
  execFileSync("adb", ["forward", "tcp:0", `tcp:${port}`], { encoding: "utf8" });

await step("La banda la sigue desde otros equipos", async () => {
  await page.goto(`${PAGE}#banda`);
  await page.getByRole("switch", { name: "Compartir por el wifi" }).click();
  await shell("cmd connectivity airplane-mode disable");
  const address = await page.getByText(/^\d+(\.\d+){3}:\d+$/).innerText();
  const code = await page.getByText(/^\d{4}$/).innerText();
  // Prender la red hace que Android redibuje todo, y la foto saldría por la mitad.
  await wait(1500);
  await photo("banda");

  const near = reach(address.split(":")[1]).trim();
  const computer = await chromium.launch({ channel: "chrome" });
  try {
    const other = await computer.newPage({ viewport: { width: 390, height: 844 } });
    const press = (name) => other.getByRole("button", { name }).click();
    await other.goto(`http://localhost:${near}/#${code}`);
    await other.getByRole("textbox", { name: /^Tu nombre/ }).fill("Director");
    await press("Entrar");
    await other.getByRole("heading", { name: "Ya estás adentro" }).waitFor();
    await page.getByRole("switch", { name: /^Director/ }).click();
    check("entra otro equipo", true, address);

    await page.goto(`${PAGE}#inicio`);
    await page.getByRole("link", { name: /^Tocar / }).click();
    await load();
    // El repertorio se acuerda de por dónde iba: si quedó en la segunda, se vuelve.
    const before = button("La anterior");
    if (await before.isVisible()) await before.click();
    await button("Parte 4").click();
    await button(/^Empezar/).click();
    await page.getByText("Compás 1 de 4").waitFor();
    await button("Repetir").click();
    const gaps = await apart(page, other, 16_000);
    // El celular simulado no tiene placa de video y dibuja a los saltos: eso no es que vayan a destiempo.
    const typical = gaps[gaps.length >> 1]?.unexplained ?? Number.POSITIVE_INFINITY;
    const told = gaps.map(({ seen, unexplained }) => `${seen} (${unexplained})`);
    check("pasan de compás a la vez", Math.abs(typical) < 100, `${told.join(", ")} ms`);

    // Un músico que la abre en el navegador de su celular. La app queda atrás, y sigue atendiendo.
    // Con el permiso ya dado, Chrome no lo pide encima de la canción.
    await shell("pm grant com.android.chrome android.permission.POST_NOTIFICATIONS");
    const chrome = await device.launchBrowser();
    const mine = await chrome.newPage();
    mine.setDefaultTimeout(60_000);
    await mine.goto(`http://${address}/#${code}`);
    await mine.getByRole("button", { name: "Entrar" }).click();
    await mine.getByRole("heading", { name: "Parte 4" }).waitFor();
    await wait(3000);
    const held = await shell(
      "dumpsys window | grep -iE 'mHoldScreen|KEEP_SCREEN_ON'; dumpsys power | grep -E 'SCREEN_BRIGHT|WINDOW_MANAGER'",
    );
    check("en el navegador del celular la pantalla queda prendida", /chrome/i.test(held), held);
    await photo("musico");
    await chrome.close();
    await shell(`am start -W -n ${APP}/.Main`);
    await wait(1500);

    // Con el que dirige bloqueado, el director suelta la parte que se repetía y pasa la canción siguiente.
    await device.close();
    [device] = await _android.devices();
    await shell("input keyevent SLEEP");
    await wait(10_000);
    const state = await other.getByRole("status").first().innerText();
    check("con el celular bloqueado sigue conectada", state === "En vivo", state);
    await press("Repitiendo");
    const title = other.getByRole("heading", { level: 1 });
    await title.filter({ hasText: "En la cruz" }).waitFor({ timeout: 60_000 });
    await other.getByText("Compás 2 de 4").waitFor();
    await press("Pausa");
    await other.getByRole("button", { name: /^Seguir/ }).waitFor();
    check("y se lo maneja desde el otro", true);
    await shell("input keyevent WAKEUP");
    await shell("wm dismiss-keyguard");
    await wait(1500);
    await connect();
    await button(/^Seguir/).waitFor();
    check("los dos quedan igual", true);
    await button("Volver al inicio").click();
    await listed();
    await page.goto(`${PAGE}#banda`);
    await page.getByRole("switch", { name: "Compartir por el wifi" }).click();
  } finally {
    await computer.close();
    await shell("cmd connectivity airplane-mode enable");
  }
});

await step("Entra a la banda con el código solo, sin salir de la app", async () => {
  const heard = [];
  // En el puerto de siempre: es donde la app pregunta quién dirige.
  const desk = await startDesk(PHOTOS, (line) => heard.push(line), 7070);
  try {
    await wifi();
    await page.goto(`${PAGE}#banda`);
    await page.getByRole("textbox", { name: /^El código/ }).fill("4821");
    await page.getByRole("textbox", { name: /^Tu nombre/ }).fill("Dami");
    await photo("banda-codigo");
    const start = Date.now();
    await button("Entrar").click();
    for (let times = 0; times < 60 && heard.length < 2; times++) await wait(200);
    const took = `${Date.now() - start} ms`;
    check("encuentra al que dirige", /^joined \d+ 4821/.test(heard[0] ?? ""), took);
    check("y le dice quién es", /"name":"Dami"/.test(heard[1] ?? ""), heard[1]);
    await photo("banda-adentro");
    await page.getByRole("link", { name: "Banda conectada" }).click();
    await button("Entrar").waitFor();
    for (let times = 0; times < 20 && !heard.at(-1)?.startsWith("left"); times++) await wait(200);
    check("al volver, sale", heard.at(-1)?.startsWith("left"), heard.at(-1));

    // Con la cámara. El celular simulado muestra un dibujo que se mueve: alcanza con que se vea.
    const scanner = button("Escanear el código");
    check("ofrece escanearlo", await scanner.isVisible());
    await scanner.click();
    const allowed =
      (await tap("While using the app", 15_000)) ||
      (await tap("Allow", 5000)) ||
      (await tap("OK", 3000));
    check("Android pregunta si puede usar la cámara", allowed);
    const seen = page.getByLabel("Lo que ve la cámara");
    const size = () => seen.evaluate((video) => video.videoWidth);
    for (let times = 0; times < 60 && !(await size()); times++) await wait(300);
    check("y se ve lo que muestra", (await size()) > 0, `${await size()} puntos de ancho`);
    await wait(1500);
    await photo("escanear");
    await button("Cerrar").click();
    await page.goto(`${PAGE}#inicio`);
    await listed();
  } finally {
    desk.stop();
    await shell("cmd connectivity airplane-mode enable");
  }
});

await step("Queda de respaldo de otro equipo", async () => {
  // Esta computadora hace del que dirige: alcanza con ver que la app llega hasta ahí por el wifi, sin `https`.
  const heard = [];
  const desk = await startDesk(PHOTOS, (line) => heard.push(line));
  try {
    await wifi();
    await page.goto(`${PAGE}#pianista`);
    await button(/^En la cruz/).click();
    await button("Banda").click();
    await button("Escribir su dirección").click();
    await page.getByRole("textbox", { name: /^La dirección/ }).fill(`10.0.2.2:${desk.port}`);
    await page.getByRole("textbox", { name: /^El código/ }).fill("4821");
    await button("Seguir a ese equipo").click();
    for (let times = 0; times < 60 && !heard.length; times++) await wait(500);
    check("llega al otro", /^joined \d+ 4821/.test(heard[0] ?? ""), heard[0]);
    await photo("respaldo");
    await button(/^En la cruz/).click();
    await button("Banda").click();
    await button("Dejar de seguir").click();
    await button("Cerrar").click();
    await button("Volver al inicio").click();
    await listed();
  } finally {
    desk.stop();
    await shell("cmd connectivity airplane-mode enable");
  }
});

await step("Pasar una canción por el wifi, ida y vuelta", async () => {
  const PIECE = 3 * 65_536;
  let file = Buffer.alloc(0);
  let offer = { songs: [], setlists: [], voice: "" };
  // Esta computadora hace del otro equipo. Primero la pide, y después la da como si allá la hubieran cambiado.
  const desk = await startDesk(PHOTOS, (line) => {
    const [, who, text] = /^said (\d+) (.*)$/.exec(line) ?? [];
    const ask = text ? JSON.parse(text) : {};
    const answer = (what) => desk.send(Number(who), JSON.stringify(what));
    if (ask.type === "songs") answer({ type: "songs", offer });
    if (ask.type === "take") answer({ type: "ready", of: "1", size: file.length });
    if (ask.type !== "piece") return;
    const piece = file.subarray(ask.at, ask.at + PIECE).toString("base64");
    desk.send(Number(who), `p 1 ${ask.at} ${piece}`);
  });
  const computer = await chromium.launch({ channel: "chrome" });
  try {
    await wifi();
    await page.goto(`${PAGE}#inicio`);
    await page.getByRole("link", { name: "Pasar por el wifi" }).click();
    await button("Dar las de este equipo").click();
    const address = await page.getByText(/^\d+(\.\d+){3}:\d+$/).innerText();
    const code = await page.getByText(/^\d{4}$/).innerText();
    const near = reach(address.split(":")[1]).trim();
    const other = await computer.newPage();
    await other.goto(`http://localhost:${near}/`);
    const got = await other.evaluate(
      async ([code, size]) => {
        const socket = new WebSocket(`ws://${location.host}/?${code}`);
        const heard = [];
        let wake = () => {};
        socket.onmessage = ({ data }) => {
          heard.push(data);
          wake();
        };
        await new Promise((done) => {
          socket.onopen = done;
        });
        /** Lo próximo que contesta y no es de la banda. */
        const answer = async (ask) => {
          socket.send(JSON.stringify(ask));
          for (;;) {
            const next = heard.shift();
            if (/^p |"type":"(songs|ready|failed|gone|closed)"/.test(next)) return next;
            if (next === undefined) {
              await new Promise((done) => {
                wake = done;
              });
            }
          }
        };
        const { offer } = JSON.parse(await answer({ type: "songs" }));
        const song = offer.songs.find(({ title }) => title === "Firme");
        const wants = { type: "take", song: song.id, setlists: [], voice: false };
        const ready = JSON.parse(await answer(wants));
        const start = performance.now();
        const pieces = [];
        for (let at = 0; at < ready.size; at += size) {
          const [, , , piece] = (await answer({ type: "piece", of: ready.of, at })).split(" ");
          pieces.push(piece);
        }
        socket.close();
        return { offer, song, size: ready.size, pieces, took: performance.now() - start };
      },
      [code, PIECE],
    );
    file = Buffer.concat(got.pieces.map((piece) => Buffer.from(piece, "base64")));
    const whole = file.length === got.size && file.toString("latin1", 0, 2) === "PK";
    const speed = (got.size / 1000 / got.took).toFixed(1);
    check("la da entera", whole, `${got.size} bytes, a ${speed} MB por segundo`);
    await photo("dar-por-el-wifi");

    offer = { songs: [{ ...got.song, mark: "otra" }], setlists: [], voice: "" };
    await page.getByRole("link", { name: "Pasar canciones por el wifi" }).click();
    await button("Escribir su dirección").click();
    await page.getByRole("textbox", { name: /^La dirección/ }).fill(`10.0.2.2:${desk.port}`);
    await page.getByRole("textbox", { name: /^El código/ }).fill("4821");
    await button("Ver qué tiene el otro").click();
    await page.getByText("Firme", { exact: true }).click();
    await wait(DOUBLE_TAP);
    await photo("traer-por-el-wifi");
    await button(/^Traer una canción/).click();
    const title = page.getByRole("textbox", { name: "Nombre de la canción" });
    await title.waitFor({ timeout: 90_000 });
    check("y la trae", (await title.inputValue()) === "Firme");
    await page.goto(`${PAGE}#inicio`);
    await listed();
  } finally {
    desk.stop();
    await computer.close();
    await shell("cmd connectivity airplane-mode enable");
  }
});

await step("Lo armado queda guardado", async () => {
  await open();
  await page.goto(`${PAGE}#pianista`);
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
  await page.goto(`${PAGE}#pianista`);
  await page.getByText("Entrada").first().waitFor();
  check("el nombre nuevo sigue después de cerrarla", true);
  const seconds = await load();
  check("las pistas también: abre rápido", seconds < 30, `${seconds.toFixed(1)} s`);
});

await step("Con un dedo: el toque que abre un panel no lo cierra", async () => {
  const panel = page.getByRole("dialog");
  await touch(button("Pads"));
  await touch(button(/^Sonido del pad/));
  check("los sonidos del pad quedan abiertos", (await panel.count()) === 1);
  await photo("sonidos-del-pad");
  await touch(panel.getByRole("button", { name: /^Piano/ }));
  await touch(panel.getByRole("button", { name: "Listo" }));
  check("se cierran con «Listo»", (await panel.count()) === 0);
  check("y queda el que se eligió", (await button("Sonido del pad: Piano").count()) === 1);
  await touch(button("Mezcla"));
  await touch(button("Qué hace cada cosa"));
  check("la ayuda de la mezcla queda abierta", (await panel.count()) === 1);
  await touch(panel.getByRole("button", { name: "Cerrar" }));
  await touch(button(/^En la cruz/));
  check("los ajustes de la canción quedan abiertos", (await panel.count()) === 1);
  await touch(panel.getByRole("button", { name: "Cerrar" }));
  check("y se cierran con la cruz", (await panel.count()) === 0);
});

await step("Un enlace de afuera se abre afuera", async () => {
  await page.goto(`${PAGE}#acerca`);
  const link = page.getByRole("link", { name: "Ver el código" });
  // La app queda atrás con el toque, y ya no contesta que lo recibió. Lo que vale es qué hay adelante.
  await link.click({ timeout: 10_000 }).catch(() => {});
  await wait(4000);
  const top = await inFront();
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
