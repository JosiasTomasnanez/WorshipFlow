/** Levanta fuera de Android el servidor que lleva adentro la app, para probarlo de verdad. */
import { spawn, spawnSync } from "node:child_process";
import { randomInt } from "node:crypto";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { createInterface } from "node:readline";

const here = import.meta.dirname;
let classes: string | undefined;

function compile(): string {
  if (classes) return classes;
  const folder = mkdtempSync(path.join(tmpdir(), "banda-"));
  const sources = [
    "../src/app/worshipflow/Band.java",
    "../src/app/worshipflow/Nearby.java",
    "Desk.java",
  ];
  const flags = ["--release", "11", "-encoding", "utf-8", "-d", folder];
  const { status, stderr, error } = spawnSync("javac", [...flags, ...sources], { cwd: here });
  if (status !== 0) throw error ?? new Error(`No compila: ${stderr}`);
  classes = folder;
  return folder;
}

export interface Desk {
  port: number;
  /** Cuánto le lleva su reloj a la hora de esta computadora, en milisegundos. */
  ahead: number;
  send(who: number, message: string): void;
  drop(who: number, code: number): void;
  /** Deja de compartir, pero sigue atendiendo pedidos por acá. */
  close(): void;
  /** Vuelve a compartir, en el mismo puerto. */
  open(): void;
  threads(): void;
  stop(): void;
}

interface AndroidDesk extends Desk {
  /** Le pregunta a esa dirección si ahí dirige alguien. Llega como `found 127.0.0.1:7070`. */
  find(port: number, address: string): void;
}

/**
 * Muestra esa carpeta. Lo que pasa con cada equipo llega a `onEvent`, igual que adentro de la app:
 * `joined 1 4821`, `said 1 {…}` o `left 1`.
 */
export async function startDesk(
  folder: string,
  onEvent: (line: string) => void = () => {},
  // Cada uno en el suyo: dos pruebas a la vez, si no, pueden terminar hablando con el servidor de la otra.
  own = 20_000 + 3 * randomInt(3000),
): Promise<AndroidDesk> {
  const java = spawn("java", ["-cp", compile(), "app.worshipflow.Desk", folder, `${own}`], {
    stdio: ["pipe", "pipe", "ignore"],
  });
  const lines = createInterface({ input: java.stdout });
  let first: number | undefined;
  const { port, ahead } = await new Promise<{ port: number; ahead: number }>((resolve, reject) => {
    java.once("exit", () => reject(new Error("El servidor no arrancó")));
    lines.on("line", (line) => {
      const [, port, ahead] = /^open (\d+) (\S+)$/.exec(line) ?? [];
      if (!port) return onEvent(line);
      first ??= Number(port);
      if (first !== Number(port))
        throw new Error(`El servidor pasó del puerto ${first} al ${port}`);
      resolve({ port: first, ahead: Number(ahead) });
    });
  });
  const order = (text: string) => java.stdin.write(`${text}\n`);
  return {
    port,
    ahead,
    send: (who, message) => order(`send ${who} ${message}`),
    drop: (who, code) => order(`drop ${who} ${code}`),
    close: () => order("close 0"),
    open: () => order("open 0"),
    threads: () => order("threads 0"),
    find: (port, address) => order(`find ${port} ${address}`),
    stop() {
      java.removeAllListeners("exit");
      java.kill();
    },
  };
}
