import { execSync } from "node:child_process";

import type { FullConfig } from "@playwright/test";
import type postgres from "postgres";

import { assertLocalSupabase } from "../supabase/local";
import { withDb } from "./support";

/**
 * Starts the local Supabase if it isn't running, and stops it again after the tests. A stack
 * that was already running, such as one started for development or by CI, is left as it is.
 * Tests find Mailpit, the database and the auth server through the variables set below.
 *
 * No test runs unless the app, already serving by now, uses that local Supabase
 * (`assertLocalSupabase`).
 *
 * Accounts (`newEmail`) this run makes go when it ends, with what they posted and hosted, so pages
 * that list everything don't slow down with every run.
 */
export default async function globalSetup(config: FullConfig) {
  let stop: (() => void) | undefined;
  const readStatus = () => JSON.parse(execSync("npx supabase status -o json", { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }));
  let status: { MAILPIT_URL: string; DB_URL: string; API_URL: string; PUBLISHABLE_KEY?: string; ANON_KEY: string };
  try {
    status = readStatus();
  } catch {
    execSync("npx supabase start", { stdio: "inherit" });
    stop = () => {
      execSync("npx supabase stop", { stdio: "inherit" });
    };
    status = readStatus();
  }
  process.env.MAILPIT_URL = status.MAILPIT_URL;
  process.env.DATABASE_URL = status.DB_URL;
  process.env.SUPABASE_API_URL = status.API_URL;
  process.env.SUPABASE_ANON_KEY = status.PUBLISHABLE_KEY ?? status.ANON_KEY;
  try {
    const response = await fetch(new URL("/sign-in", config.projects[0].use.baseURL));
    assertLocalSupabase(response.headers.get("Content-Security-Policy"), status.API_URL);
  } catch (error) {
    stop?.();
    throw error;
  }
  const [{ startedAt }] = await withDb((sql) => sql<[{ startedAt: string }]>`select now()::text as "startedAt"`);
  return async () => {
    await withDb((sql) => removeAccountsSince(sql, startedAt));
    stop?.();
  };
}

/** Deletes the test accounts made since `startedAt`. What they wrote that would outlive them goes first. */
async function removeAccountsSince(sql: postgres.Sql, startedAt: string) {
  await sql.begin(async (tx) => {
    await tx`
      create temporary table gone on commit drop as
      select id from auth.users where email ~ '^e2e-[0-9a-f-]{36}@example\\.com$' and created_at >= ${startedAt}::timestamptz
    `;
    await tx`delete from public.sessions where id in (select session_id from public.session_hosts where profile_id in (select id from gone))`;
    await tx`delete from public.update_posts where author_id in (select id from gone)`;
    await tx`delete from public.incident_reports where reporter_id in (select id from gone)`;
    await tx`delete from public.community_reports where reporter_id in (select id from gone) or subject_id in (select id from gone)`;
    await tx`delete from public.chats where member_a in (select id from gone) or member_b in (select id from gone)`;
    await tx`delete from auth.users where id in (select id from gone)`;
  });
}
