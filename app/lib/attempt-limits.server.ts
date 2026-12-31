/**
 * Counting sign-in emails, wrong codes and public forms, so nobody can use up the hour's sign-in
 * emails, flood an inbox or guess a code (docs/strategy-security.md → How access works). Supabase has limits
 * of its own, but every request from the app reaches it from Cloudflare's addresses, not the visitor's.
 */
import type { Db } from "~/lib/db.server";
import { ATTEMPT_LIMITS, networkOf, type LimitedAttempt } from "~/lib/attempt-limits";

export async function hash(value: string): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value)));
  return [...digest].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

/**
 * Counts an attempt before it's made, so many at once can't all slip under the limit. False,
 * counting nothing, when the address or the network has had its share for the hour.
 */
export async function mayAttempt(sql: Db, kind: LimitedAttempt, args: { email: string; ip: string | null }): Promise<boolean> {
  const network = networkOf(args.ip);
  const address = await hash(args.email);
  const from = network && (await hash(network));
  const limit = ATTEMPT_LIMITS[kind];
  return sql.begin(async (tx) => {
    // The address first, then the network, everywhere, so two requests never wait on each other.
    await tx`select pg_advisory_xact_lock(hashtextextended(${`attempt:${kind}:address:${address}`}, 0))`;
    if (from) await tx`select pg_advisory_xact_lock(hashtextextended(${`attempt:${kind}:network:${from}`}, 0))`;
    const [row] = await tx<{ address: number; network: number }[]>`
      select (select count(*)::int from public.limited_attempts
              where kind = ${kind} and address_hash = ${address} and at > now() - interval '1 hour') as address,
             (select count(*)::int from public.limited_attempts
              where kind = ${kind} and network_hash = ${from} and at > now() - interval '1 hour') as network
    `;
    if (row!.address >= limit.address || row!.network >= limit.network) return false;
    await tx`insert into public.limited_attempts (kind, address_hash, network_hash) values (${kind}, ${address}, ${from})`;
    return true;
  }) as Promise<boolean>;
}

/** The visitor's address, which Cloudflare sets on every request, replacing any they send. */
export const visitorIp = (request: Request) => request.headers.get("CF-Connecting-IP");

/** Forgets an address's wrong codes once one is right. */
export async function clearCodeAttempts(sql: Db, email: string): Promise<void> {
  await sql`delete from public.limited_attempts where kind = 'sign-in-code' and address_hash = ${await hash(email)}`;
}

/** Deletes attempts more than a day old. */
export async function purgeAttempts(sql: Db): Promise<void> {
  await sql`delete from public.limited_attempts where at < now() - interval '1 day'`;
}
