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
        test: { name: "scripts", root: "scripts", environment: "node", include: ["*.test.mjs"] },
      },
      {
        // Lo que se puede probar sin un celular. Necesita Java.
        test: {
          name: "android",
          root: "apps/android/test",
          environment: "node",
          include: ["*.test.mjs"],
        },
      },
      {
        // El programa para compu. Lo compila con Rust.
        test: {
          name: "compu",
          root: "crates/wf-desk/tests",
          environment: "node",
          include: ["*.test.mjs"],
        },
      },
    ],
  },
});
