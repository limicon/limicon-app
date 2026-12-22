import { fileURLToPath } from "node:url";

import { defineConfig } from "vitest/config";

import { LOCAL_DATABASE_URL } from "./supabase/local";

// Kept apart from vite.config.ts so tests run in plain Node, without the Cloudflare and React
// Router build plugins.
export default defineConfig({
  // Resolves the `~/` imports the app uses, from the tsconfig `paths`.
  resolve: {
    tsconfigPaths: true,
    // Lets `app/test/app.ts` run the real root middleware outside the Workers runtime.
    alias: { "cloudflare:workers": fileURLToPath(new URL("./app/test/cloudflare-workers.ts", import.meta.url)) },
  },
  test: {
    include: ["app/**/*.test.{ts,tsx}", "supabase/tests/**/*.test.ts", "scripts/**/*.test.ts"],
    // The app's tests sit in a separate TypeScript project from `supabase/local.ts`, so they get
    // the address from here.
    env: { DATABASE_URL: LOCAL_DATABASE_URL },
    // For a test that hangs. The first test to open a page also loads the page's code, which takes over
    // a second, and several times that on a busy computer.
    testTimeout: 20_000,
    // `npm run test:coverage`. Files no test opens count too, so they show up as gaps.
    coverage: {
      include: ["app/**/*.{ts,tsx}", "workers/**/*.ts", "supabase/*.ts"],
      exclude: ["app/test/**", "app/**/*.test.{ts,tsx}", "app/lib/test-db.ts"],
      reporter: ["text-summary", "html", "json-summary"],
      reportsDirectory: "coverage",
    },
  },
});
