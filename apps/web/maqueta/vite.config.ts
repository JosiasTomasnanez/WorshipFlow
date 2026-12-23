import { fileURLToPath } from "node:url";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import { alias, withLicenses } from "../vite.config.ts";

/** La maqueta es una página suelta que anda en cualquier carpeta. */
export default defineConfig({
  root: fileURLToPath(new URL(".", import.meta.url)),
  base: "./",
  plugins: [react(), tailwindcss(), withLicenses],
  resolve: { alias },
  build: {
    outDir: "../dist-maqueta",
    emptyOutDir: true,
    target: ["chrome111", "safari16.4", "firefox128"],
    assetsInlineLimit: 0,
  },
});
