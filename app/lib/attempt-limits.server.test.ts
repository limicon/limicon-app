import { expect, test } from "vitest";

import type { Db } from "./db.server";
import { ATTEMPT_LIMITS, type LimitedAttempt } from "./attempt-limits";
import { clearCodeAttempts, mayAttempt, purgeAttempts } from "./attempt-limits.server";
import { connectTestDb } from "./test-db";

const { inRolledBackTransaction } = connectTestDb();

/** How many of `tries` attempts are let through. */
async function allowed(tx: Db, tries: number, attempt: (n: number) => Parameters<typeof mayAttempt>[2], kind: LimitedAttempt = "sign-in-email") {
  let count = 0;
  for (let n = 0; n < tries; n++) if (await mayAttempt(tx, kind, attempt(n))) count++;
  return count;
}

test("one address gets so many an hour, wherever they come from, and others aren't held up", async () => {
  await inRolledBackTransaction(async (tx) => {
    const { address } = ATTEMPT_LIMITS["sign-in-email"];
    expect(await allowed(tx, address + 2, (n) => ({ email: "ada@example.org", ip: `203.0.113.${n}` }))).toBe(address);
    expect(await mayAttempt(tx, "sign-in-email", { email: "bo@example.org", ip: "203.0.113.1" })).toBe(true);
    // Codes are counted apart from emails.
    expect(await mayAttempt(tx, "sign-in-code", { email: "ada@example.org", ip: "203.0.113.1" })).toBe(true);
    await tx`update public.limited_attempts set at = now() - interval '61 minutes'`;
    expect(await mayAttempt(tx, "sign-in-email", { email: "ada@example.org", ip: "203.0.113.1" })).toBe(true);
  });
});

test("one network gets so many an hour, whatever addresses it asks about", async () => {
  await inRolledBackTransaction(async (tx) => {
    const { network } = ATTEMPT_LIMITS["sign-in-email"];
    expect(await allowed(tx, network + 2, (n) => ({ email: `u${n}@example.org`, ip: `2001:db8:1:2::${n + 1}` }))).toBe(network);
    expect(await mayAttempt(tx, "sign-in-email", { email: "ada@example.org", ip: "2001:db8:1:3::1" })).toBe(true);
    // Without an address to go by, only the email's own limit holds.
    expect(await allowed(tx, network + 2, (n) => ({ email: `v${n}@example.org`, ip: null }))).toBe(network + 2);
  });
});

test("a right code clears that address's wrong ones, and old attempts are erased, with nothing readable kept", async () => {
  await inRolledBackTransaction(async (tx) => {
    const attempt = { email: "ada@example.org", ip: "203.0.113.1" };
    const { address } = ATTEMPT_LIMITS["sign-in-code"];
    expect(await allowed(tx, address + 1, () => attempt, "sign-in-code")).toBe(address);
    await clearCodeAttempts(tx, attempt.email);
    expect(await mayAttempt(tx, "sign-in-code", attempt)).toBe(true);
    expect(JSON.stringify(await tx`select * from public.limited_attempts`)).not.toMatch(/ada@|203\.0\.113/);
    await tx`update public.limited_attempts set at = now() - interval '25 hours'`;
    await purgeAttempts(tx);
    expect(await tx`select 1 from public.limited_attempts`).toHaveLength(0);
  });
});
