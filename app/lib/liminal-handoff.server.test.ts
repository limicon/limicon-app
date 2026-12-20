import { expect, test } from "vitest";

import type { Db } from "./db.server";
import { newSecret } from "./liminal-handoff";
import { consumeHandoff, createHandoff } from "./liminal-handoff.server";
import { connectTestDb } from "./test-db";

// Runs against the local Supabase database, with the app's own connection options.
const { inRolledBackTransaction } = connectTestDb();

async function account(tx: Db) {
  const email = `handoff-${crypto.randomUUID()}@example.org`;
  const [user] = await tx<{ id: string }[]>`
    insert into auth.users (id, email, aud, role) values (gen_random_uuid(), ${email}, 'authenticated', 'authenticated') returning id
  `;
  return { id: user!.id, email };
}

test("a code signs in its account once, only in the browser that asked", async () => {
  await inRolledBackTransaction(async (tx) => {
    const { id, email } = await account(tx);
    const state = newSecret();
    const code = (await createHandoff(tx, id, state))!;
    expect(code).toBeTruthy();
    // Another browser's state doesn't match, and the try uses the code up.
    expect(await consumeHandoff(tx, code, newSecret())).toBeNull();
    expect(await consumeHandoff(tx, code, state)).toBeNull();

    const again = (await createHandoff(tx, id, state))!;
    expect(await consumeHandoff(tx, again, state)).toBe(email);
    expect(await consumeHandoff(tx, again, state)).toBeNull();
    expect(await consumeHandoff(tx, "not-a-code", state)).toBeNull();
  });
});

test("a code expires, and deactivated accounts get none", async () => {
  await inRolledBackTransaction(async (tx) => {
    const { id } = await account(tx);
    const state = newSecret();
    const code = (await createHandoff(tx, id, state))!;
    await tx`update public.liminal_handoffs set expires_at = now() - interval '1 second'`;
    expect(await consumeHandoff(tx, code, state)).toBeNull();

    const late = (await createHandoff(tx, id, state))!;
    await tx`update public.profiles set deactivated_at = now() where id = ${id}`;
    expect(await consumeHandoff(tx, late, state)).toBeNull();
    expect(await createHandoff(tx, id, state)).toBeNull();
    expect(await createHandoff(tx, id, "not a state")).toBeNull();
  });
});
