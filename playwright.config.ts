import { defineConfig, devices } from "@playwright/test";

const port = 4173;

// The e2e suite runs against the built Worker in workerd (`vite preview`), the closest local
// match to what's deployed. `npm run test:e2e` builds first.
export default defineConfig({
  testDir: "e2e",
  globalSetup: "./e2e/global-setup.ts",
  // Each test has accounts and content of its own. A file whose tests share a setting opts out.
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  reporter: process.env.CI ? [["github"], ["html", { open: "never" }]] : "list",
  use: {
    baseURL: `http://localhost:${port}`,
    // Recording every test takes a quarter of the run. Locally, re-run a failure with `--trace on`.
    trace: process.env.CI ? "retain-on-failure" : "off",
    // The site's drifting lights are drawn on the CPU here, which takes a whole core for each open
    // page. People who ask for less motion get the same pages without them.
    contextOptions: { reducedMotion: "reduce" },
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: {
    command: `npx vite preview --port ${port} --strictPort`,
    url: `http://localhost:${port}`,
    reuseExistingServer: !process.env.CI,
  },
});
