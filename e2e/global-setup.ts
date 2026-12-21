import { execSync } from "node:child_process";

import type { FullConfig } from "@playwright/test";

import { assertLocalSupabase } from "../supabase/local";
import { withDb } from "./support";

/**
 * Starts the local Supabase if it isn't running, and stops it again after the tests. A stack
 * that was already running, such as one started for development or by CI, is left as it is.
 * Tests find Mailpit through `process.env.MAILPIT_URL` and the database through
 * `process.env.DATABASE_URL`.
 *
 * No test runs unless the app, already serving by now, uses that local Supabase
 * (`assertLocalSupabase`).
 *
 * Earlier runs' accounts (`newEmail`) lose their roles, so the Team page doesn't grow with every run
 * until it's slow to test. The hour leaves alone a run going on at the same time.
 */
export default async function globalSetup(config: FullConfig) {
  let teardown: (() => void) | undefined;
  try {
    execSync("npx supabase status", { stdio: "ignore" });
  } catch {
    execSync("npx supabase start", { stdio: "inherit" });
    teardown = () => {
      execSync("npx supabase stop", { stdio: "inherit" });
    };
  }

  const status = JSON.parse(execSync("npx supabase status -o json", { encoding: "utf8" }));
  process.env.MAILPIT_URL = status.MAILPIT_URL;
  process.env.DATABASE_URL = status.DB_URL;
  try {
    const response = await fetch(new URL("/sign-in", config.projects[0].use.baseURL));
    assertLocalSupabase(response.headers.get("Content-Security-Policy"), status.API_URL);
  } catch (error) {
    teardown?.();
    throw error;
  }
  await withDb((sql) => sql`
    delete from public.admin_permissions a using auth.users u
    where u.id = a.profile_id and u.email ~ '^e2e-[0-9a-f-]{36}@example\\.com$' and a.granted_at < now() - interval '1 hour'
  `);
  return teardown;
}
