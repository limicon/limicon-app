/**
 * The database and Supabase parts of one-click sign-in to Liminal Calendar (liminal-handoff.ts).
 */
import { createClient } from "@supabase/supabase-js";

import type { Db } from "~/lib/db.server";
import { HANDOFF_SECONDS, hashSecret, isSecret, newSecret } from "~/lib/liminal-handoff";
import type { SupabaseClient } from "~/lib/supabase.server";

/**
 * Saves a one-time code for `profileId`, tied to the browser's `state`, and returns the code.
 * Only active accounts get one. Clears out expired codes on the way.
 */
export async function createHandoff(sql: Db, profileId: string, state: string): Promise<string | null> {
  if (!isSecret(state)) return null;
  const code = newSecret();
  const [codeHash, stateHash] = await Promise.all([hashSecret(code), hashSecret(state)]);
  await sql`delete from public.liminal_handoffs where expires_at < now()`;
  const rows = await sql`
    insert into public.liminal_handoffs (code_hash, state_hash, profile_id, expires_at)
    select ${codeHash}, ${stateHash}, p.id, now() + make_interval(secs => ${HANDOFF_SECONDS})
    from public.profiles p
    where p.id = ${profileId} and p.deactivated_at is null
    returning 1
  `;
  return rows.length ? code : null;
}

/**
 * Uses up a code: the account's email when the code is unexpired, matches the browser's state
 * and belongs to an active account, else null. A code works once, right or wrong.
 */
export async function consumeHandoff(sql: Db, code: string | null, state: string | null): Promise<string | null> {
  if (!isSecret(code) || !isSecret(state)) return null;
  const [codeHash, stateHash] = await Promise.all([hashSecret(code), hashSecret(state)]);
  const [row] = await sql<{ email: string | null }[]>`
    with used as (
      delete from public.liminal_handoffs where code_hash = ${codeHash}
      returning state_hash, profile_id, expires_at
    )
    select u.email
    from used
    join public.profiles p on p.id = used.profile_id and p.deactivated_at is null
    join auth.users u on u.id = used.profile_id
    where used.state_hash = ${stateHash} and used.expires_at > now()
  `;
  return row?.email ?? null;
}

/**
 * Signs `email`'s account in on this request's Supabase client, which writes the session cookies
 * for this address. Supabase's secret key makes a sign-in token without sending any email, and
 * the request's own client then redeems it as a sign-in link would. Returns whether it worked.
 */
export async function signInAs(
  supabase: SupabaseClient,
  settings: { url: string; secretKey: string },
  email: string,
): Promise<boolean> {
  const admin = createClient(settings.url, settings.secretKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
  const { data, error } = await admin.auth.admin.generateLink({ type: "magiclink", email });
  const tokenHash = data?.properties?.hashed_token;
  if (error || !tokenHash) return false;
  const verified = await supabase.auth.verifyOtp({ token_hash: tokenHash, type: "email" });
  return !verified.error && Boolean(verified.data.session);
}
