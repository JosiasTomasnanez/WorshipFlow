import { fileURLToPath } from "node:url";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

/** Sin estas dos cabeceras el navegador no deja compartir memoria entre hilos. */
const isolation = {
  "Cross-Origin-Opener-Policy": "same-origin",
  "Cross-Origin-Embedder-Policy": "require-corp",
};

export const alias = {
  "@libretracks": fileURLToPath(
    new URL("../../vendor/libretracks/packages/shared/src/charts", import.meta.url),
  ),
};

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: { alias },
  server: { headers: isolation },
  preview: { headers: isolation },
  worker: { format: "es" },
  build: { target: ["chrome111", "safari16.4", "firefox128"] },
});
