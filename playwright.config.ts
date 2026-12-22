import { defineConfig, devices } from "@playwright/test";

/** Con `E2E_URL` se prueba otra dirección, por ejemplo la app ya publicada. */
const published = process.env.E2E_URL;

/** Prueba la app ya compilada, con las mismas cabeceras que cuando está publicada. */
export default defineConfig({
  testDir: "apps/web/e2e",
  // Miden sonido en tiempo real: dos a la vez se molestan.
  workers: 1,
  timeout: 120_000,
  forbidOnly: Boolean(process.env.CI),
  reporter: process.env.CI ? [["github"], ["list"]] : "list",
  use: {
    baseURL: published ?? "http://localhost:4173",
  },
  projects: [
    { name: "chromium", use: { ...devices["Pixel 7"] } },
    // El motor de Safari. No es un iPhone, pero avisa si algo de la app no existe ahí.
    { name: "webkit", use: { ...devices["iPhone 15"] } },
  ],
  webServer: published
    ? undefined
    : {
        command: "npx vite preview apps/web --port 4173 --strictPort",
        url: "http://localhost:4173",
        reuseExistingServer: !process.env.CI,
      },
});
