import { defineConfig, devices } from "@playwright/test";

/**
 * UI smoke tests (PLAN task 14): the main paths in a real browser. Run with
 * `npm run e2e`; kept out of `npm run check` so that stays fast.
 *
 * They run against a production build, as deployed. That also lets them run
 * while `npm run dev` is open: Next.js allows one dev server per folder.
 */
const PORT = 3100;

export default defineConfig({
  testDir: "e2e",
  fullyParallel: true,
  reporter: "list",
  use: { baseURL: `http://localhost:${PORT}`, trace: "retain-on-failure" },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: {
    command: `npm run build && npx next start --port ${PORT}`,
    url: `http://localhost:${PORT}`,
    reuseExistingServer: !process.env.CI,
    timeout: 180_000,
  },
});
