/** Levanta fuera de Android el servidor que lleva adentro la app, para probarlo de verdad. */
import { spawn, spawnSync } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { createInterface } from "node:readline";

const here = import.meta.dirname;
let classes: string | undefined;

function compile(): string {
  if (classes) return classes;
  const folder = mkdtempSync(path.join(tmpdir(), "banda-"));
  const sources = ["../src/app/worshipflow/Band.java", "Desk.java"];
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
  /** Vuelve a compartir. Si nadie usó el puerto mientras tanto, es el mismo. */
  open(): void;
  threads(): void;
  stop(): void;
}

/**
 * Muestra esa carpeta. Lo que pasa con cada equipo llega a `onEvent`, igual que adentro de la app:
 * `joined 1 4821`, `said 1 {…}` o `left 1`.
 */
export async function startDesk(
  folder: string,
  onEvent: (line: string) => void = () => {},
): Promise<Desk> {
  const java = spawn("java", ["-cp", compile(), "app.worshipflow.Desk", folder], {
    stdio: ["pipe", "pipe", "ignore"],
  });
  const lines = createInterface({ input: java.stdout });
  const { port, ahead } = await new Promise<{ port: number; ahead: number }>((resolve, reject) => {
    java.once("exit", () => reject(new Error("El servidor no arrancó")));
    lines.on("line", (line) => {
      const [, port, ahead] = /^open (\d+) (\S+)$/.exec(line) ?? [];
      if (port) resolve({ port: Number(port), ahead: Number(ahead) });
      else onEvent(line);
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
    stop() {
      java.removeAllListeners("exit");
      java.kill();
    },
  };
}
