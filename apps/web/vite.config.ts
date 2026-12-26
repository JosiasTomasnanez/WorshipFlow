import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig, type Plugin, transformWithOxc } from "vite";

/** Lo que manda `public/_headers` para una dirección: una sola fuente para probar y para publicar. */
function publishedHeaders(address: string): Record<string, string> {
  const text = readFileSync(new URL("public/_headers", import.meta.url), "utf8");
  const headers: Record<string, string> = {};
  for (const [, route = "", lines = ""] of text.matchAll(/^(\/.*)\n((?: {2}.*\n)+)/gm)) {
    const [start = "", rest] = route.split("*");
    if (rest === undefined ? address !== route : !address.startsWith(start)) continue;
    for (const [, name = "", value = ""] of lines.matchAll(/^ {2}(.*?): (.*)$/gm)) {
      headers[name] = value;
    }
  }
  return headers;
}

// Mientras se programa, Vite agrega código suelto en la página que la política no dejaría correr.
const { "Content-Security-Policy": policy = "", ...development } = publishedHeaders("/*");

/** `vite preview` solo sabe mandar lo mismo para todas las direcciones, y algunas llevan algo propio. */
const asPublished: Plugin = {
  name: "cabeceras-como-publicado",
  configurePreviewServer({ middlewares }) {
    middlewares.use(({ url = "/" }, response, next) => {
      const own = publishedHeaders(url.replace(/\?.*/, ""));
      const set = response.setHeader.bind(response);
      for (const name in own) set(name, own[name] as string);
      response.setHeader = (name, value) => (name in own ? response : set(name, value));
      next();
    });
  },
};

/** La que ven los demás músicos en su navegador. La da el equipo que dirige, por el wifi. */
const BAND = "banda.html";

/**
 * Adentro de la app de Android no hay un servidor que mande cabeceras: la política va en la página. Lo
 * de `frame-ancestors` ahí no se puede, y tampoco hace falta. En una compu la da el programa, que tiene una para
 * cada página.
 */
const withPolicy = (desk: boolean): Plugin => ({
  name: "politica-en-la-pagina",
  transformIndexHtml: (_, { path: page }) => {
    const base = policy.replace(/;\s*frame-ancestors[^;]*/, "");
    // Esa habla con el equipo que se la dio, y deja la pantalla encendida con un video que lleva adentro.
    const own = page.endsWith(BAND)
      ? `${base.replace(/connect-src [^;]*/, "connect-src 'self' ws:")}; media-src data:`
      : // La app habla con el programa que se la muestra.
        desk
        ? base.replace("connect-src", "connect-src ws://localhost:*")
        : base;
    return [
      {
        tag: "meta",
        attrs: { "http-equiv": "Content-Security-Policy", content: own },
        injectTo: "head-prepend",
      },
    ];
  },
});

interface License {
  name: string;
  version: string;
  license: string;
  source: string;
  text: string;
}

/** Quedan en lo que se publica sin pasar por el código de la app. */
const HIDDEN = ["@fontsource-variable/geist", "@fontsource-variable/geist-mono", "tailwindcss"];

/** Las licencias de todo lo que lleva adentro lo publicado. Cada una pide que su texto vaya con la app. */
export const withLicenses = (desk = false): Plugin => ({
  name: "licencias",
  apply: "build",
  generateBundle() {
    const local = (file: string) => readFileSync(new URL(file, import.meta.url), "utf8");
    const find = createRequire(import.meta.url).resolve;
    const folders = new Set(HIDDEN.map((name) => path.dirname(find(`${name}/package.json`))));
    for (const id of this.getModuleIds()) {
      const folder = /^\0?(.*\/node_modules\/(?:@[^/]+\/)?[^/]+)\//.exec(id)?.[1];
      if (folder && existsSync(`${folder}/package.json`)) folders.add(folder);
    }
    const all: License[] = JSON.parse(local("src/audio/wasm/licenses.json"));
    if (desk) {
      const known = new Set(all.map(({ name, version }) => `${name} ${version}`));
      const more: License[] = JSON.parse(local("src/audio/wasm/licenses-desk.json"));
      all.push(...more.filter(({ name, version }) => !known.has(`${name} ${version}`)));
    }
    all.push({
      name: "MuseScore General HQ",
      version: "0.2.1",
      license: "MIT",
      source: "https://packages.ubuntu.com/musescore-general-soundfont",
      text: local("src/audio/wasm/instruments.txt"),
    });
    all.push({
      name: "Kokoro",
      version: "1.0",
      license: "Apache-2.0",
      source: "https://github.com/hexgrad/kokoro",
      text: local("src/audio/wasm/voice.txt"),
    });
    all.push({
      name: "Whisper",
      version: "tiny",
      license: "MIT",
      source: "https://github.com/openai/whisper",
      text: local("src/audio/wasm/words.txt"),
    });
    all.push({
      name: "Spleeter",
      version: "4stems",
      license: "MIT",
      source: "https://github.com/deezer/spleeter",
      text: local("src/audio/wasm/split.txt"),
    });
    for (const folder of folders) {
      const { name, version, license } = JSON.parse(readFileSync(`${folder}/package.json`, "utf8"));
      const source = `https://www.npmjs.com/package/${name}/v/${version}`;
      all.push({ name, version, license, source, text: readFileSync(`${folder}/LICENSE`, "utf8") });
    }
    const same = new Map<string, License[]>();
    for (const one of all) {
      const text = one.text.trim();
      same.set(text, [...(same.get(text) ?? []), one]);
    }
    const parts = [...same].map(([text, group]) => {
      const names = group.map(
        (one) => `${one.name} ${one.version} (${one.license})\n${one.source}`,
      );
      return `${"—".repeat(16)}\n${names.join("\n")}\n\n${text}\n`;
    });
    this.emitFile({ type: "asset", fileName: "licencias.txt", source: parts.join("\n") });
    this.emitFile({ type: "asset", fileName: "agpl.txt", source: local("../../LICENSE") });
  },
});

/** Los instrumentos y lo que entiende a la voz guía pesan más que toda la app, y para tocar no hacen falta. */
const isExtra = (file: string) => file.endsWith(".bin");
/** Lo que separa una canción entera pesa más que todo eso junto, y muchos no lo van a usar nunca. */
const isSeldom = (file: string) => /\/split-[^/]*\.bin$/.test(file);

/** Arma `sw.js`, el que guarda la app para abrirla sin internet, con la lista de todo lo publicado. */
const withOfflineCopy: Plugin = {
  name: "copia-sin-internet",
  apply: "build",
  async writeBundle({ dir = "" }) {
    const version = createHash("sha256");
    const files: string[] = [];
    const all = readdirSync(dir, { recursive: true, encoding: "utf8" });
    for (const name of all.filter((one) => path.extname(one) || one === "_headers").sort()) {
      if (name === "sw.js") continue;
      version.update(name).update(readFileSync(path.join(dir, name)));
      // Las cabeceras no se piden, pero se guardan con cada archivo: si cambian, es otra versión.
      if (name === "_headers") continue;
      files.push(name === "index.html" ? "/" : `/${name.replaceAll(path.sep, "/")}`);
    }
    // La página queda primera.
    files.sort();
    const source = readFileSync(new URL("sw/sw.ts", import.meta.url), "utf8");
    const { code } = await transformWithOxc(source, "sw.ts");
    const known = {
      FILES: files.filter((file) => !isExtra(file)),
      LATER: files.filter((file) => isExtra(file) && !isSeldom(file)),
      SELDOM: files.filter(isSeldom),
      VERSION: version.digest("hex").slice(0, 16),
    };
    const constants = Object.entries(known).map(
      ([name, value]) => `const ${name} = ${JSON.stringify(value)};\n`,
    );
    writeFileSync(path.join(dir, "sw.js"), constants.join("") + code);
  },
};

/** Las que traen todo adentro: no hay nada que guardar para cuando no haya internet. */
const PACKED = ["android", "desk"];

export default defineConfig(({ mode }) => ({
  plugins: [
    react(),
    tailwindcss(),
    withLicenses(mode === "desk"),
    asPublished,
    PACKED.includes(mode) && withPolicy(mode === "desk"),
    !PACKED.includes(mode) && withOfflineCopy,
  ],

  server: { headers: development },
  worker: { format: "es" },
  build: {
    target: ["chrome111", "safari16.4", "firefox128"],
    // En KB. Se guarda entera para abrir sin internet: partirla no ahorra nada.
    chunkSizeWarningLimit: 800,
    rolldownOptions: {
      input: ["index.html", ...(PACKED.includes(mode) ? [BAND] : [])].map((page) =>
        fileURLToPath(new URL(page, import.meta.url)),
      ),
    },
  },
}));
