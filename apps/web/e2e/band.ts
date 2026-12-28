/** El equipo que dirige y los que lo miran, con el servidor de la app de Android en el medio. */
import { execFileSync } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { createServer } from "node:http";
import { networkInterfaces, tmpdir } from "node:os";
import path from "node:path";
import type { Browser, BrowserContextOptions, Page } from "@playwright/test";
import { type Desk, startDesk } from "../../android/test/desk.ts";
import { listen } from "./listen";

/**
 * La de esta computadora, y no `localhost`: al navegador de cada músico le llega sin `https`, y le faltan
 * todas las cosas que eso no deja hacer.
 */
const ADDRESS =
  Object.values(networkInterfaces())
    .flat()
    .find((one) => one && !one.internal && one.family === "IPv4")?.address ?? "127.0.0.1";

/** A cualquier otro lado no hay cómo llegar: en ese wifi puede no haber internet. */
export const NOWHERE_ELSE = { server: "http://localhost:9", bypass: ADDRESS };

const folders = new Map<string, string>();

/** La página como va adentro de la app de Android, o del programa para la compu. */
export function built(mode: "android" | "desk" = "android"): string {
  const known = folders.get(mode);
  if (known) return known;
  const folder = mkdtempSync(path.join(tmpdir(), `banda-pagina-${mode}-`));
  folders.set(mode, folder);
  const web = path.resolve(import.meta.dirname, "..");
  const options = ["--mode", mode, "--outDir", folder, "--emptyOutDir", "--logLevel", "warn"];
  // Va a su propia carpeta: no molesta a otro que esté armando la app.
  options.push("--bypass-lock");
  execFileSync("npx", ["vite", "build", web, ...options], { stdio: "inherit" });
  return folder;
}

interface Follow {
  code?: string;
  name?: string;
  as?: BrowserContextOptions;
}

export interface Band {
  desk: Desk;
  /** Por dónde se entra. */
  address: string;
  /** Entra otro equipo, en su propio navegador. */
  follow(options?: Follow): Promise<Page>;
  stop(): Promise<void>;
}

/** Le da a esa página lo que tendría adentro de la app. Va antes de abrirla. */
export async function lead(page: Page, browser: Browser): Promise<Band> {
  const desk = await startDesk(built(), (line) => {
    page
      .evaluate((news) => postMessage(news, "*"), line)
      .catch(() => {
        // Se cerró: ya no hay a quién contarle.
      });
  });
  const orders = ["open", "close", "send", "drop"] as const;
  await page.exposeFunction("desk", (what: (typeof orders)[number], who: number, more: never) =>
    desk[what](who, more),
  );
  await page.addInitScript(
    ({ port, ahead, address }) => {
      const { desk } = globalThis as unknown as { desk: (...order: unknown[]) => void };
      Object.assign(globalThis, {
        bandServer: {
          open() {
            desk("open");
            return port;
          },
          close: () => desk("close"),
          addresses: () => address,
          send: (who: number, message: string) => desk("send", who, message),
          drop: (who: number, code: number) => desk("drop", who, code),
          clock: () => performance.timeOrigin + performance.now() + ahead,
          find: () => postMessage("found ", "*"),
          near() {},
        },
      });
    },
    { port: desk.port, ahead: desk.ahead, address: ADDRESS },
  );
  const others = following(browser, desk.port);
  return {
    desk,
    address: `${ADDRESS}:${desk.port}`,
    follow: others.follow,
    async stop() {
      await others.close();
      desk.stop();
    },
  };
}

/** Los que miran, cada uno en su propio navegador. */
export function following(browser: Browser, port: number) {
  const contexts: { close(): Promise<void> }[] = [];
  return {
    async follow({ code = "", name = "", as = {} }: Follow = {}) {
      const context = await browser.newContext({ proxy: NOWHERE_ELSE, ...as });
      contexts.push(context);
      const other = await context.newPage();
      other.on("pageerror", (error) => {
        throw error;
      });
      other.on("console", (message) => {
        // Mientras el otro no comparte, prueba cada tanto y no lo encuentra.
        const waiting = message.text().startsWith("WebSocket connection to");
        if (message.type() === "error" && !waiting) throw new Error(message.text());
      });
      await other.goto(`http://${ADDRESS}:${port}/#${code}`);
      if (name) await other.getByRole("textbox", { name: /^Tu nombre/ }).fill(name);
      return other;
    },
    async close() {
      for (const context of contexts) await context.close();
    },
  };
}

export interface Second {
  /** Otro equipo con la app, que también podría dirigir. Encuentra solo a los que están en `hosts`. */
  open(options?: { hosts?: readonly string[]; as?: BrowserContextOptions }): Promise<Page>;
  stop(): void;
}

/**
 * La misma app, en la dirección donde la muestra el programa de la compu: es la única, además de la de Android, desde la que
 * se puede entrar en el equipo que dirige. El puerto es siempre el mismo: no puede haber dos a la vez.
 */
export async function secondApp(browser: Browser, address = ""): Promise<Second> {
  const server = createServer(async ({ url }, response) => {
    const file = await fetch(new URL(url ?? "/", address));
    const sent = [...file.headers].filter(
      ([name]) => !/^(content-(encoding|length)|transfer)/.test(name),
    );
    response.writeHead(file.status, Object.fromEntries(sent));
    response.end(Buffer.from(await file.arrayBuffer()));
  });
  await new Promise<void>((done) => server.listen(7077, "127.0.0.1", done));
  return {
    async open({ hosts = [], as = {} } = {}) {
      const context = await browser.newContext({
        ...as,
        baseURL: "http://localhost:7077",
        serviceWorkers: "block",
        proxy: { ...NOWHERE_ELSE, bypass: `${NOWHERE_ELSE.bypass},localhost` },
      });
      const page = await context.newPage();
      page.on("pageerror", (error) => {
        throw error;
      });
      await listen(page);
      await page.addInitScript((found) => {
        const server = { open: () => 0, addresses: () => "", clock: () => performance.now() };
        const find = () => setTimeout(() => postMessage(`found ${found}`, "*"), 300);
        Object.assign(globalThis, {
          bandServer: { ...server, find, near() {}, close() {}, send() {}, drop() {} },
        });
      }, hosts.join(" "));
      return page;
    },
    stop() {
      server.closeAllConnections();
      server.close();
    },
  };
}
