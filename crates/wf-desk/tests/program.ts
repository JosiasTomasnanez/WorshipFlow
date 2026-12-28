/** Levanta el programa de la compu, y le habla como la página. */
import { type ChildProcess, execFileSync, spawn } from "node:child_process";
import { randomInt } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import { createInterface } from "node:readline";
import type { Desk } from "../../../apps/android/test/desk.ts";

const ROOT = path.resolve(import.meta.dirname, "../../..");
let built: string | undefined;

/** Con `E2E_DESK`, uno ya compilado: el que se va a entregar. */
function compiled(): string {
  if (process.env.E2E_DESK) return process.env.E2E_DESK;
  if (built) return built;
  execFileSync("cargo", ["build", "--quiet", "-p", "wf-desk"], { cwd: ROOT, stdio: "inherit" });
  built = path.join(
    ROOT,
    "target/debug",
    `worshipflow${process.platform === "win32" ? ".exe" : ""}`,
  );
  return built;
}

export interface Program {
  /** Donde está la app. */
  port: number;
  band: number;
  child: ChildProcess;
  /** Le habla como la página. */
  call(headers?: Record<string, string>): WebSocket;
  stop(): void;
}

/** Sin ventana. Con `folder` muestra esa carpeta, y no lo que lleva adentro. */
export async function startProgram(folder?: string): Promise<Program> {
  // Cada uno en el suyo: dos pruebas a la vez, si no, pueden terminar hablando con el de la otra.
  const own = 30_000 + 5 * randomInt(3000);
  const flags = ["--alone", "--port", `${own}`, "--band-port", `${own + 1}`];
  if (folder) flags.push("--folder", folder);
  const child = spawn(compiled(), flags, { stdio: ["pipe", "pipe", "inherit"] });
  await new Promise<void>((resolve, reject) => {
    child.once("exit", () => reject(new Error("El programa no arrancó")));
    createInterface({ input: child.stdout }).once("line", () => resolve());
  });
  const host = `127.0.0.1:${own}`;
  return {
    port: own,
    band: own + 1,
    child,
    call(headers = { origin: `http://${host}` }) {
      // El de Node deja decir de qué página viene, que un navegador pone solo.
      const options = { headers } as unknown as string[];
      return new WebSocket(`ws://${host}/desk`, options);
    },
    stop() {
      child.removeAllListeners("exit");
      child.kill();
    },
  };
}

/** Cuántos hilos tiene andando. Cada sistema lo cuenta a su manera. */
function threadsOf(id: number): number {
  const ask = (command: string, ...flags: string[]) =>
    execFileSync(command, flags, { encoding: "utf8" });
  if (process.platform === "win32") {
    return Number(
      ask("powershell", "-NoProfile", "-Command", `(Get-Process -Id ${id}).Threads.Count`),
    );
  }
  // El primer renglón es el título.
  if (process.platform === "darwin") return ask("ps", "-M", `${id}`).trim().split("\n").length - 1;
  return Number(/^Threads:\s+(\d+)/m.exec(readFileSync(`/proc/${id}/status`, "utf8"))?.[1]);
}

/** Lo mismo que hace el de Android, para probar los dos con lo mismo. */
export async function startDesk(folder: string, onEvent: (line: string) => void): Promise<Desk> {
  const program = await startProgram(folder);
  const line = program.call();
  const order = (text: string) => line.send(text);
  const { port, ahead } = await new Promise<{ port: number; ahead: number }>((resolve) => {
    let ahead = 0;
    line.addEventListener("open", () => {
      order(`t ${performance.now()}`);
      order("open");
    });
    line.addEventListener("message", ({ data }) => {
      const [what, first, second] = String(data).split(" ");
      if (what === "t") ahead = Number(second) - performance.timeOrigin - performance.now();
      else if (what === "opened") resolve({ port: Number(first), ahead });
      else onEvent(String(data));
    });
  });
  return {
    port,
    ahead,
    send: (who, message) => order(`send ${who} ${message}`),
    drop: (who, code) => order(`drop ${who} ${code}`),
    close: () => order("close"),
    open: () => order("open"),
    threads: () => onEvent(`threads ${threadsOf(program.child.pid ?? 0)}`),
    stop() {
      line.close();
      program.stop();
    },
  };
}
