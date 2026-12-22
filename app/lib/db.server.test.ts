import { describe, expect, test } from "vitest";

import { asActor, type Db } from "./db.server";
import { connectTestDb } from "./test-db";

const { inRolledBackTransaction } = connectTestDb();

/** The test's transaction with a `begin` that rolls back on its own, as the app's connection has. */
const asConnection = (tx: Db): Db =>
  new Proxy(tx, { get: (target, key) => (key === "begin" ? (tx as any).savepoint : Reflect.get(target, key)) });

describe("asActor", () => {
  const add = (sql: Db, email: string) => sql`insert into public.contacts (email, source) values (${email}, 'signup')`;
  const saved = async (sql: Db, email: string) => (await sql`select 1 from public.contacts where email = ${email}`).length === 1;
  const ACTOR = "11111111-1111-4111-8111-111111111111";
  const address = () => `actor-${crypto.randomUUID()}@example.org`;

  test("keeps what a form post wrote unless it ends in a server error", () => inRolledBackTransaction(async (tx) => {
    for (const [status, kept] of [[200, true], [302, true], [409, true], [500, false], [502, false]] as const) {
      const email = address();
      const response = await asActor(asConnection(tx), ACTOR, async (db) => {
        await add(db, email);
        return new Response(null, { status });
      });
      expect([response.status, await saved(tx, email)], String(status)).toEqual([status, kept]);
    }
  }));

  test("undoes everything when the work throws, and passes the error on", () => inRolledBackTransaction(async (tx) => {
    const email = address();
    await expect(asActor(asConnection(tx), ACTOR, async (db) => {
      await add(db, email);
      throw new Error("broke");
    })).rejects.toThrow("broke");
    expect(await saved(tx, email)).toBe(false);
  }));

  test("a transaction inside it can fail alone, with or without options", () => inRolledBackTransaction(async (tx) => {
    const [kept, undone] = [address(), address()];
    await asActor(asConnection(tx), ACTOR, async (db) => {
      await db.begin("isolation level serializable", async (inner) => void (await add(inner as unknown as Db, kept)));
      await db.begin(async (inner) => {
        await add(inner as unknown as Db, undone);
        throw new Error("inner");
      }).catch(() => {});
      expect(await db`select current_setting('app.actor') as actor`).toEqual([{ actor: ACTOR }]);
      return new Response();
    });
    expect([await saved(tx, kept), await saved(tx, undone)]).toEqual([true, false]);
  }));
});
