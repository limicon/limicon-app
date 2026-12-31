# Supabase

The hosted Supabase project behind limicon-app's database and sign-in, and how to change it. [`config-cloudflare.md`](config-cloudflare.md) covers how the app reaches it, and [`process-local-development.md`](process-local-development.md) covers the local Supabase.

## Where things live

| Piece | Where | Notes |
|---|---|---|
| Database and sign-in | Supabase project `limicon-app` (`kgvkzvocadtlbntpmutq`) in the **Limicon** Supabase organization, `us-east-1` | Free plan, Nano compute. Automatic row-level security is on, so new tables start locked. |

**Authentication → URL Configuration** has the Site URL `https://limicon-app.limicon.workers.dev` and the redirect URL `https://limicon-app.limicon.workers.dev/auth/callback`. Change both if the app's address changes. Supabase accepts any page on the Site URL's own address, so email links' `?next=` needs no entry there; Liminal Calendar's address needs one ([`feature-liminal-calendar.md`](feature-liminal-calendar.md#setup-outside-the-code)).

The Google sign-in provider's secret is under **Authentication → Sign In / Providers → Google**; [`config-googlecloud.md`](config-googlecloud.md) covers the client it belongs to.

## Changing the hosted database

Migrations reach the hosted database when their commit lands on `main`: CI applies them just before it deploys the code that needs them ([`process-deploy.md`](process-deploy.md)). Merging is the go-ahead, so review a migration in its pull request as a production write.

By hand, for a hand deploy or a repair, follow `AGENTS.md` → Production safety: the hosted database holds real data, so run one command at a time, with a human's go-ahead before each write. A migration applied ahead of its code goes live before the code that needs it, and breaks the live app if the live code can't work with it.

1. `npx supabase login` once per computer, then `npx supabase link --project-ref kgvkzvocadtlbntpmutq`.
2. `npx supabase db push --remote --dry-run` lists the migrations that would run, without running them.
3. After a go-ahead, `npx supabase db push --remote` applies them. Supabase asks for its own confirmation; an agent adds `--yes` only once the human has approved that exact push.
4. Check the result with a read-only query: `npx supabase db query --remote --read-only "<sql>"`.

`db push` applies every migration file in `supabase/migrations/`, committed or not, so read the dry run's list: another agent working in the same folder may have left an unfinished migration there. To apply one migration alone, after a go-ahead for it, run its file inside `begin;` and `commit;` with `npx supabase db query --remote -f <file>`, then record it with `npx supabase migration repair --status applied <version> --remote`, so the next push skips it.

## Admins

Admins manage roles in the console: the Users, Roles and Team pages ([`feature-admin-console.md`](feature-admin-console.md)). A role is a row in `admin_roles`; a person holds a role through a row in `admin_permissions`, whose `permission` names the role's key. The built-in Admin role's key is `full`. Holding any role lets a person into the Members area without a ticket.

The Team page invites by email, and the first time that address signs in, which confirms it, a trigger turns the invitation into the role and removes it. The same invitation in SQL, a production write that needs a go-ahead like any other, with the address in lowercase:

```sql
insert into public.admin_invitations (email, permission) values ('name@example.org', 'full');
```

Addresses go only into the database, never into the repository, which is public. Admins can't remove the Admin role from anyone but themselves in the console; taking it from someone else is a production write in `admin_permissions`.

## Data API

The Data API is off, since the app reads data through Hyperdrive. PostgREST still runs, and logs `schema "pg_pgrst_no_exposed_schemas" does not exist` for its missing placeholder schema. The hosted database points it at an empty schema instead ([Supabase's guide](https://supabase.com/docs/guides/troubleshooting/schema-pg_pgrst_no_exposed_schemas-does-not-exist)):

```sql
create schema pgrst_no_exposed_schemas;
alter role authenticator set pgrst.db_schemas = 'pgrst_no_exposed_schemas';
notify pgrst;
```

This role setting overrides the dashboard and is invisible to migrations. Undo it before turning the Data API back on:

```sql
alter role authenticator reset pgrst.db_schemas;
notify pgrst;
```

## Connection pooling

The session pooler's pool size is 30, set in the dashboard's connection pooling settings. Each client of the session pooler holds one of its connections for as long as it stays connected, and the pooler refuses clients past the pool size with `EMAXCONNSESSION`, which the app logs as `write CONNECTION_CLOSED`.

The pooler's clients are Hyperdrive, which may open 20 connections and briefly more ([`config-cloudflare.md`](config-cloudflare.md)), plus CI's migrations and any scripts. Keep the pool size about 10 above Hyperdrive's limit, and change the two together. The rest of the Nano compute's 60 connections serve Supabase's own Auth, Storage and Realtime; above 48, 80% of 60, Supabase warns of instability.

## Sign-in email

Supabase sends sign-in links and email-change confirmations through Postmark's SMTP server, on the Sign-in stream, from team@limicon.org ([`config-postmark.md`](config-postmark.md#supabase-sign-in-email)). **Authentication → Rate Limits** caps these emails per hour. It's set to 200 an hour, which covers a registration rush and still limits abuse of the sign-in form. The app's other email doesn't count toward it.

The sign-in email's link carries a token hash to `/auth/callback`, which verifies it only when the page posts it back, so mail scanners that open links can't use them up, and the link works in any browser, after a click in one that didn't ask for it (`app/routes/auth-callback.tsx`). The email also has a code, for the app on a phone ([`feature-phone-app.md`](feature-phone-app.md#the-app)), shown as two groups. **Email OTP Length**, under **Authentication → Sign In / Providers → Email**, sets its length: 8 digits, which makes guessing a hundred times harder than 6. The app accepts 6 to 8. The template is `supabase/templates/sign-in.html`, which the local Supabase uses through `supabase/config.toml`. The hosted copy is pasted in by hand, subject and body, under **Authentication → Emails → Templates**, into both **Magic link or OTP** and **Confirm sign up**: **Confirm email** is on, so a new address gets the confirmation email. Paste it only while the live app has the callback that reads token hashes, and put Supabase's defaults back before rolling the app back past it, or no emailed link works. The callback also accepts the default templates' PKCE links, which work only in the browser that asked.

## Sign-in key

The app calls Supabase Auth with a publishable key, `app_sign_in`, kept private as the Worker secret `SUPABASE_SIGN_IN_KEY`. Anyone who has it can ask for sign-in emails and try codes without going through the app's limits ([`strategy-security.md`](strategy-security.md#how-access-works)), so keep it out of the repository and chats. The key in `cloudflare.config.ts` is deleted in Supabase and opens nothing: without the secret, nobody can sign in on the hosted app.

To replace it:

1. In Supabase, under **Project Settings → API Keys**, create another publishable key.
2. Save it with `npm run secret:put SUPABASE_SIGN_IN_KEY`.
3. Sign in on the live site by email and with Google.
4. Only then delete the old key in Supabase. Sign-in breaks if it's deleted while the app still uses it.

Nothing sends this key to browsers: the app has no browser Supabase client.

## Changing the database password

The password lives in the Hyperdrive configuration and in `SUPABASE_DB_URL`, the secret CI migrates with, in GitHub's `production` environment ([`config-github.md`](config-github.md) → Environments). That secret is the session pooler connection string from the dashboard's **Connect** panel, with the password filled in; GitHub's runners can't reach the IPv6-only direct connection. After resetting the password in Supabase (**Project Settings → Database**), enter it in the Cloudflare dashboard under **Hyperdrive → `limicon-db` → Settings**, check there that caching is still off, and update the secret. A password with only letters and numbers avoids quoting and URL-encoding problems.
