/// <reference types="node" />
// Vitest runs this in Node, which the app's own tsconfig doesn't include.
import postgres from "postgres";
import { afterAll } from "vitest";

import type { Db } from "./db.server";

/**
 * Connects a test file to the local database, with the app's own client options, and closes the
 * connection after the file's tests. `vitest.config.ts` sets `DATABASE_URL`.
 */
export function connectTestDb() {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is unset; run database tests through Vitest");
  const sql = postgres(url, { max: 1, fetch_types: false, onnotice: () => {} });
  afterAll(() => sql.end());

  /** Runs `work` in a transaction that always rolls back, so tests leave no rows behind. */
  async function inRolledBackTransaction(work: (tx: Db) => Promise<void>) {
    const rollback = new Error("rollback");
    try {
      await sql.begin(async (tx) => {
        // A transaction runs the same tagged-template queries as the client the app passes around.
        await work(tx as unknown as Db);
        throw rollback;
      });
    } catch (error) {
      // A failed check in `work` reaches Vitest as it was thrown, with its own stack.
      if (error !== rollback) throw error;
    }
  }

  return { sql, inRolledBackTransaction };
}

/**
 * Deletes earlier rows of a table inside a test's transaction, for one that counts everything in it.
 * It skips rows another test holds rather than waiting for them, so files running at once don't
 * block each other.
 */
export async function clearTable(tx: Db, table: string): Promise<void> {
  await tx.unsafe(`delete from public.${table} where ctid in (select ctid from public.${table} for update skip locked)`);
}

/**
 * Holds one view of the database for the rest of a test's transaction, for one that counts everyone's
 * rows before and after a change. Otherwise the second count includes what e2e runs and dev servers
 * committed in between. Call it before the transaction's first query.
 */
export async function holdSnapshot(tx: Db): Promise<void> {
  await tx`set transaction isolation level repeatable read`;
}

/**
 * Empties the email queue inside a test's transaction, for one that sends what's due. Files that do
 * take turns, since sending holds rows that another would count; give them a longer `testTimeout`.
 */
export async function takeOutbox(tx: Db): Promise<void> {
  await tx`select pg_advisory_xact_lock(hashtext('test:email_outbox'))`;
  await tx`delete from public.email_outbox`;
}
