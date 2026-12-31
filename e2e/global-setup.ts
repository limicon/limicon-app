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
 * that list everything don't slow down with every run. A run stopped partway never gets there, so each
 * run starts by removing accounts more than a day old, which no run still going can be using.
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
  await withDb(removeOldAccounts);
  // Registration is open while the tests run, whatever the setting was.
  const [{ startedAt, editionId, wasOpen }] = await withDb((sql) => sql<[{ startedAt: string; editionId: string; wasOpen: boolean }]>`
    update public.editions e set registration_open = true
    from (select id, registration_open from public.editions order by year desc limit 1) before
    where e.id = before.id returning now()::text as "startedAt", e.id as "editionId", before.registration_open as "wasOpen"
  `);
  return async () => {
    await withDb((sql) => sql`update public.editions set registration_open = ${wasOpen} where id = ${editionId}`);
    await withDb((sql) => removeAccounts(sql, sql`created_at >= ${startedAt}::timestamptz`));
    stop?.();
  };
}

/**
 * Deletes the accounts stopped runs left. Another folder's tests may be using the same rows, so this
 * gives up before the database's one-second deadlock check could fail them, and a later run tries again.
 */
async function removeOldAccounts(sql: postgres.Sql) {
  await sql`set lock_timeout = '500ms'`;
  try {
    await removeAccounts(sql, sql`(created_at is null or created_at < now() - interval '1 day')`);
  } catch (error) {
    const lockNotAvailable = "55P03";
    if ((error as { code?: string }).code !== lockNotAvailable) throw error;
    console.warn("Left old test accounts in place: other tests are using the database.");
  }
}

/** Deletes the test accounts matching `made`, a condition on when they were made. What they wrote that would outlive them goes first. */
async function removeAccounts(sql: postgres.Sql, made: postgres.PendingQuery<postgres.Row[]>) {
  await sql.begin(async (tx) => {
    await tx`
      create temporary table gone on commit drop as
      select id from auth.users where email ~ '^e2e-[0-9a-f-]{36}@example\\.com$' and ${made}
    `;
    await tx`delete from public.sessions where id in (select session_id from public.session_hosts where profile_id in (select id from gone))`;
    await tx`delete from public.update_posts where author_id in (select id from gone)`;
    await tx`delete from public.co_creation_submissions where profile_id in (select id from gone)`;
    await tx`delete from public.incident_reports where reporter_id in (select id from gone)`;
    await tx`delete from public.community_reports where reporter_id in (select id from gone) or subject_id in (select id from gone)`;
    await tx`
      create temporary table gone_chats on commit drop as
      select id from public.chats where member_a in (select id from gone) or member_b in (select id from gone)
        or id in (select chat_id from public.chat_group_members where profile_id in (select id from gone))
    `;
    await tx`delete from public.chat_messages where chat_id in (select id from gone_chats)`;
    await tx`delete from public.chats where id in (select id from gone_chats)`;
    await tx`delete from auth.users where id in (select id from gone)`;
  });
}
