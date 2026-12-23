import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig, type Plugin } from "vite";
import { VitePWA } from "vite-plugin-pwa";

export const alias = {
  "@libretracks": fileURLToPath(
    new URL("../../vendor/libretracks/packages/shared/src/charts", import.meta.url),
  ),
};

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

/**
 * Adentro de la app de Android no hay un servidor que mande cabeceras: la política va en la página. Lo
 * de `frame-ancestors` ahí no se puede, y tampoco hace falta.
 */
const withPolicy: Plugin = {
  name: "politica-en-la-pagina",
  transformIndexHtml: () => [
    {
      tag: "meta",
      attrs: {
        "http-equiv": "Content-Security-Policy",
        content: policy.replace(/;\s*frame-ancestors[^;]*/, ""),
      },
      injectTo: "head-prepend",
    },
  ],
};

interface License {
  name: string;
  version: string;
  license: string;
  source: string;
  text: string;
}

/** Quedan en lo que se publica sin pasar por el código de la app. */
const HIDDEN = [
  "@fontsource-variable/geist",
  "@fontsource-variable/geist-mono",
  "tailwindcss",
  "workbox-core",
  "workbox-precaching",
  "workbox-routing",
];

/** Las licencias de todo lo que lleva adentro lo publicado. Cada una pide que su texto vaya con la app. */
export const withLicenses: Plugin = {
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
    for (const folder of folders) {
      const { name, version, license } = JSON.parse(readFileSync(`${folder}/package.json`, "utf8"));
      const source = `https://www.npmjs.com/package/${name}/v/${version}`;
      all.push({ name, version, license, source, text: readFileSync(`${folder}/LICENSE`, "utf8") });
    }
    const same = Map.groupBy(all, ({ text }) => text.trim());
    const parts = [...same].map(([text, group]) => {
      const names = group.map(
        (one) => `${one.name} ${one.version} (${one.license})\n${one.source}`,
      );
      return `${"—".repeat(16)}\n${names.join("\n")}\n\n${text}\n`;
    });
    this.emitFile({ type: "asset", fileName: "licencias.txt", source: parts.join("\n") });
    this.emitFile({ type: "asset", fileName: "agpl.txt", source: local("../../LICENSE") });
  },
};

export default defineConfig(({ mode }) => ({
  plugins: [
    react(),
    tailwindcss(),
    withLicenses,
    asPublished,
    mode === "android" && withPolicy,
    VitePWA({
      // La app de Android ya trae todo: no hay nada que guardar para cuando no haya internet.
      disable: mode === "android",
      // La versión nueva se guarda y espera a que se cierre la app. Nunca se recarga sola: podría
      // ser en medio de una canción.
      registerType: "prompt",
      // La guarda `src/ui/offline.ts`, que además cuenta si se pudo.
      injectRegister: false,
      manifest: {
        id: "/",
        name: "WorshipFlow",
        short_name: "WorshipFlow",
        description: "Pistas, click y letra para tocar en vivo, también sin internet.",
        lang: "es-AR",
        display: "standalone",
        background_color: "#101215",
        theme_color: "#101215",
        icons: [
          { src: "/icon-192.png", sizes: "192x192", type: "image/png" },
          { src: "/icon-512.png", sizes: "512x512", type: "image/png" },
          { src: "/icon-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
        ],
      },
      workbox: {
        globPatterns: ["**/*.{html,js,css,wasm,woff2,svg,png,txt}"],
        // El lector de audio pesa casi 2 MB, y sin él no hay música.
        maximumFileSizeToCacheInBytes: 8e6,
      },
    }),
  ],
  resolve: { alias },
  server: { headers: development },
  worker: { format: "es" },
  build: { target: ["chrome111", "safari16.4", "firefox128"] },
}));
