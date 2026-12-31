import postgres from "postgres";

/**
 * A Postgres connection through Hyperdrive, which pools connections near the database, so each
 * request opens its own client. It connects as a role that bypasses row-level security: every
 * query must check the signed-in member's permissions itself.
 */
export function createDb(connectionString: string) {
  return postgres(connectionString, {
    // Hyperdrive limits how many connections one Worker invocation can open.
    max: 5,
    // Skips a lookup of custom Postgres types on every new connection.
    fetch_types: false,
  });
}

export type Db = ReturnType<typeof createDb>;

/** Runs `work` in one transaction, given to it as a `Db`. */
export const inTransaction = <T>(db: Db, work: (tx: Db) => Promise<T>) => db.begin((tx) => work(tx as unknown as Db)) as Promise<T>;

const rollback = Symbol("rollback");

/**
 * Runs `work` in one transaction with `app.actor` set to `actorId`, which the change log's
 * triggers record as who made each change: nobody, for someone registering without an account.
 * `work` gets the transaction as a `Db`: its own `begin` becomes a savepoint, so code that opens a
 * transaction still can. A response with a server error rolls the transaction back, as a thrown
 * error would.
 */
export async function asActor(sql: Db, actorId: string | null, work: (tx: Db) => Promise<Response>): Promise<Response> {
  let response: Response | undefined;
  try {
    await sql.begin(async (tx) => {
      await tx`select set_config('app.actor', ${actorId ?? ""}, true)`;
      // `begin` may take options first; a savepoint takes only the callback.
      const savepoint = (...args: unknown[]) => tx.savepoint(args.at(-1) as (sql: typeof tx) => unknown);
      const db = new Proxy(tx, { get: (target, key) => (key === "begin" ? savepoint : Reflect.get(target, key)) });
      response = await work(db as unknown as Db);
      if (response.status >= 500) throw rollback;
    });
  } catch (error) {
    if (error !== rollback) throw error;
  }
  return response!;
}
