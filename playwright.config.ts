import { defineConfig, devices } from "@playwright/test";

/** Con `E2E_URL` se prueba otra dirección, por ejemplo la app ya publicada. */
const published = process.env.E2E_URL;
/** Con `E2E_CHROME`, otro navegador: uno viejo, como el de un celu que no se actualiza. */
const executablePath = process.env.E2E_CHROME;

/** Prueba la app ya compilada, con las mismas cabeceras que cuando está publicada. */
export default defineConfig({
  testDir: "apps/web/e2e",
  // Miden sonido en tiempo real: dos a la vez se molestan. En GitHub se reparten entre varias máquinas.
  workers: 1,
  fullyParallel: true,
  timeout: 120_000,
  forbidOnly: Boolean(process.env.CI),
  reporter: process.env.CI ? [["github"], ["list"]] : "list",
  use: {
    baseURL: published ?? "http://localhost:4173",
    launchOptions: executablePath ? { executablePath } : {},
  },
  // Safari no está: el de Playwright trabaja como ventana privada, y así no se pueden guardar pistas.
  projects: [{ name: "chromium", use: { ...devices["Pixel 7"] } }],
  webServer: published
    ? undefined
    : {
        command: "npx vite preview apps/web --port 4173 --strictPort",
        url: "http://localhost:4173",
        reuseExistingServer: !process.env.CI,
      },
});
