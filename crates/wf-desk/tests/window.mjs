/**
 * El programa como lo abre una persona, con el navegador que haya en esta compu. Va aparte de las demás pruebas porque
 * abre ventanas de verdad, y las cierra: `node crates/wf-desk/tests/window.mjs <programa>`.
 */
import { execFileSync, spawn } from "node:child_process";
import { once } from "node:events";
import { createServer } from "node:http";
import { setTimeout as wait } from "node:timers/promises";

const [program] = process.argv.slice(2);
const HERE = "http://localhost:7077/desk";
const windows = process.platform === "win32";

const state = () =>
  fetch(HERE).then(
    (answer) => answer.text(),
    () => "",
  );

async function until(what, seconds, check) {
  for (let left = seconds * 4; left > 0; left--) {
    if (await check()) return console.log(`  bien  ${what}`);
    await wait(250);
  }
  throw new Error(`No pasó: ${what}`);
}

function open() {
  const one = { code: undefined };
  const child = spawn(program, { stdio: "ignore" });
  child.once("exit", (code) => {
    one.code = code;
  });
  return one;
}

/** Solo el que abrió el programa, que se reconoce por la carpeta donde guarda las cosas. */
function closeWindow() {
  const own = "WorshipFlow.navegador";
  if (!windows) return execFileSync("pkill", ["-i", "-f", `user-data-dir=.*${own}`]);
  // El que busca también lo tiene escrito: sin la segunda condición se cerraría a sí mismo.
  const which = `$_.CommandLine -match 'user-data-dir=.*${own}' -and $_.ProcessId -ne $PID`;
  const find = `Get-CimInstance Win32_Process | Where-Object { ${which} }`;
  const stop = `${find} | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }`;
  return execFileSync("powershell", ["-NoProfile", "-Command", stop]);
}

const first = open();
await until("abre la app en una ventana", 120, async () => (await state()).includes("a la vista"));

const second = open();
await until("si se lo abre de nuevo, muestra el que ya estaba", 30, () => second.code === 0);
await wait(3000);
if (!(await state()).includes("a la vista")) throw new Error("Se perdió la primera ventana");

closeWindow();
await until("al cerrar la ventana se cierra solo", 40, () => first.code === 0);
await until("y no queda atendiendo", 5, async () => (await state()) === "");

const other = createServer((_, answer) => answer.end("otra cosa")).listen(7077, "127.0.0.1");
await once(other, "listening");
const blocked = open();
await until("si otro programa ocupa su lugar, lo dice y no se queda", 30, () => blocked.code === 1);
other.close();
process.exit(0);
