import { defineConfig } from "vitest/config";
import { alias } from "./apps/web/vite.config.ts";

export default defineConfig({
  test: {
    projects: [
      {
        resolve: { alias },
        test: {
          name: "web",
          root: "apps/web",
          environment: "node",
          include: ["src/**/*.test.ts"],
        },
      },
      {
        test: { name: "scripts", root: "scripts", environment: "node", include: ["*.test.mjs"] },
      },
      {
        // Las pruebas propias de LibreTracks, tal como vienen.
        test: {
          name: "libretracks",
          root: "vendor/libretracks/packages/shared",
          environment: "node",
          globals: true,
          include: ["src/**/*.test.ts"],
        },
      },
    ],
  },
});
