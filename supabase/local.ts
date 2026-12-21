/**
 * The local Supabase database, for tests. Its port is `[db] port` in `config.toml`, and
 * `cloudflare.config.ts` gives the app the same address, as Hyperdrive's `dev.connectionString`.
 */
export const LOCAL_DATABASE_URL = "postgresql://postgres:postgres@127.0.0.1:54372/postgres";

/**
 * Throws unless the app under test signs people in through the local Supabase at `apiUrl`. A test
 * run fills in forms with made-up people, so against the hosted project it would create accounts
 * and send email. `csp` is the app's Content-Security-Policy header, whose form-action names the
 * Supabase address the app is using (app/lib/security-headers.ts). Without one the address is
 * unknown, which is refused too.
 */
export function assertLocalSupabase(csp: string | null, apiUrl: string): void {
  const formAction = csp?.split(";").map((part) => part.trim()).find((part) => part.startsWith("form-action "));
  const targets = formAction?.split(/\s+/).slice(1) ?? [];
  if (targets.includes(new URL(apiUrl).origin)) return;
  throw new Error(
    `Refusing to run: the app under test isn't using the local Supabase (${apiUrl}). ` +
      `It may be using the hosted one. Its form targets: ${targets.join(" ") || "none found"}. ` +
      "Check SUPABASE_URL in .dev.vars, and stop any other server on this port.",
  );
}
