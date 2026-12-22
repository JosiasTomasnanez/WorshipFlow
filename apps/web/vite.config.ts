import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import { VitePWA } from "vite-plugin-pwa";

export const alias = {
  "@libretracks": fileURLToPath(
    new URL("../../vendor/libretracks/packages/shared/src/charts", import.meta.url),
  ),
};

/** Las cabeceras de `/*` en `public/_headers`: una sola fuente para probar y para publicar. */
function publishedHeaders(): Record<string, string> {
  const text = readFileSync(new URL("public/_headers", import.meta.url), "utf8");
  const rules = /^\/\*\n((?: {2}.*\n)+)/m.exec(text)?.[1] ?? "";
  return Object.fromEntries(
    rules
      .trim()
      .split("\n")
      .map((line) => line.trim().split(/: (.*)/, 2)),
  );
}

const headers = publishedHeaders();
// Mientras se programa, Vite agrega código suelto en la página que la política no dejaría correr.
const { "Content-Security-Policy": _, ...development } = headers;

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      // La versión nueva se guarda y espera a que se cierre la app. Nunca se recarga sola: podría
      // ser en medio de una canción.
      registerType: "prompt",
      injectRegister: "script-defer",
      manifest: {
        id: "/",
        name: "WorshipFlow",
        short_name: "WorshipFlow",
        description: "Pistas, click y letra para tocar en vivo, también sin internet.",
        lang: "es-AR",
        display: "standalone",
        background_color: "#00292e",
        theme_color: "#00292e",
        icons: [
          { src: "/icon-192.png", sizes: "192x192", type: "image/png" },
          { src: "/icon-512.png", sizes: "512x512", type: "image/png" },
          { src: "/icon-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
        ],
      },
      workbox: {
        globPatterns: ["**/*.{html,js,css,wasm,woff2,svg,png}"],
        // El lector de audio pesa casi 2 MB, y sin él no hay música.
        maximumFileSizeToCacheInBytes: 8e6,
      },
    }),
  ],
  resolve: { alias },
  server: { headers: development },
  preview: { headers },
  worker: { format: "es" },
  build: { target: ["chrome111", "safari16.4", "firefox128"] },
});
