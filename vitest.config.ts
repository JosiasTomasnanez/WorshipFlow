import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    projects: [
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
