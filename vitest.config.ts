import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    projects: [
      {
        test: {
          name: "web",
          root: "apps/web",
          environment: "node",
          include: ["src/**/*.test.ts"],
        },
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
