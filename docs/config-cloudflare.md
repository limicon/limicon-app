# Cloudflare

Where limicon-app runs on Cloudflare, and who can open it. [`process-deploy.md`](process-deploy.md) covers deploying, [`config-supabase.md`](config-supabase.md) covers the database and sign-in, [`config-googlecloud.md`](config-googlecloud.md) covers Google sign-in, and [`process-local-development.md`](process-local-development.md) covers running it locally.

## Where things live

| Piece | Where | Notes |
|---|---|---|
| The app | Cloudflare Worker `limicon-app` in the **Limicon** Cloudflare account, at https://limicon-app.limicon.workers.dev | `cloudflare.config.ts` pins the account, so deploys can't land in a personal account. Placed in `aws:us-east-1`; responses carry `cf-placement: remote-IAD` (Ashburn, Virginia). |
| Who can open it | Anyone with the address | The test site is shared by link, with no Cloudflare Access lock. While `SEARCH_INDEXING` in `cloudflare.config.ts` is `off`, every page sends `X-Robots-Tag: noindex, nofollow`, so search engines don't list it. Switch it to `on` when limicon.org points here. To lock the site again, the Worker's **Access** tab puts Cloudflare Access in front of it. |
| Logs | On, without query strings (`observability` in `cloudflare.config.ts`) | Query strings can hold one-time sign-in codes and what people searched for. |
| Past versions | Closed by `previewUrls: false` in `cloudflare.config.ts` | Cloudflare can give each version its own address, `<start of the version ID>-limicon-app.limicon.workers.dev`, and it would run old code on the live database and secrets. CI's public logs print the IDs. Rolling back doesn't need these addresses. |
| Uploaded images and files | R2 bucket `limicon-media`, bound as `MEDIA` | Holds what admins upload: the event image, and images and files in rich text. The app serves them at `/media/<key>`. Also holds copies of each build's files, under `build/` ([`strategy-deployment.md`](strategy-deployment.md#while-a-deploy-spreads)). Locally, the bucket is kept on disk under `.cloudflare`. Create the hosted bucket once, before the first deploy that needs it: `npx cf r2 buckets create --name limicon-media`. |
| Rate limit | `EVENTS_LIMIT` in `cloudflare.config.ts` | 600 posts a minute to `/api/events` from one address. The address is used for the limit and never stored ([`feature-analytics.md`](feature-analytics.md)). |
| Cron Triggers | `triggers` in `cloudflare.config.ts` | Every minute, the app's background work. Daily at 09:20 UTC, early morning in Toronto, Limicon's statistics: totals, then deleting events past their date. |
| Database connection | Hyperdrive configuration `limicon-db` | Reaches Supabase through its session pooler, since Hyperdrive couldn't reach the direct connection. Opens at most 20 connections to the pooler (`--origin-connection-limit` in `npx cf hyperdrive edit`), which must stay below the pooler's pool size of 30 ([`config-supabase.md`](config-supabase.md) → Connection pooling). Read caching is off, so every page sees current data, including a member's own change the moment after they make it; with it on, Hyperdrive answered repeated reads from a 60-second cache. The app runs next to the database, so uncached reads cost a few milliseconds. Turn caching back on only with `npx cf hyperdrive edit <id> --caching-disabled false`, and only alongside a second, uncached configuration for reads that must be fresh. Holds the database password; [`config-supabase.md`](config-supabase.md) covers changing it. |

The Supabase address is in `cloudflare.config.ts`, with `GOOGLE_SIGN_IN_ENABLED` and `SEARCH_INDEXING`. All are public. The publishable key there is deleted in Supabase; the app signs in with `SUPABASE_SIGN_IN_KEY` ([`config-supabase.md`](config-supabase.md#sign-in-key)). Hyperdrive keeps the database password, and Worker secrets hold the rest ([`strategy-security.md`](strategy-security.md) → Secrets).

## Settings and modes

`.dev.vars` can fill only the settings `cloudflare.config.ts` declares as secrets; a text value written there always wins. So the config declares each public setting, such as `SUPABASE_URL`, by build mode:

| Mode | Used by | Public settings come from |
|---|---|---|
| `hosted` | `npm run build:hosted`, `npm run deploy`, CI's deploy | The values in `cloudflare.config.ts` |
| `production` | `npm run build`, `npm run preview`, `npm run test:e2e` | `.dev.vars` |
| `development` | `npm run dev` | `.dev.vars` |

- **Adding a public setting:** declare it with `setting(...)` and add it to `.dev.vars.example`. A plain `bindings.text(...)` gives local runs the hosted value.
- **Adding a secret:** save it with `npm run secret:put NAME`. To use one locally, list it as `local` too, and add it to `.dev.vars.example`; names the config doesn't list never reach the app.
- **Keeping the two apart:** deploys refuse any build but a hosted one, only a hosted build is named `limicon-app`, and `vite preview` refuses to serve one. The e2e suite also checks which Supabase the running app uses.

`cf` commands that manage storage and other resources, such as `cf r2 objects delete`, act on the live account unless you add `--local`.

## Deploy token

CI deploys with `CLOUDFLARE_API_TOKEN`, a secret in GitHub's `production` environment ([`config-github.md`](config-github.md) → Environments). It's an account-owned API token, `limicon-app GitHub deploy` (**Manage Account → Account API Tokens**), from the **Edit Cloudflare Workers** template plus **Hyperdrive Read**. With no expiry and no IP filter, it holds:

- Write on Workers Scripts, Workers Routes (all zones in the account), Workers KV Storage, Workers R2 Storage, Workers Observability, Workers CI, Workers Containers, CF Agents and Pages
- Read on Workers Tail, Hyperdrive and Account Settings

To replace it, create a new token, update the secret, then delete the old token.

## Human check on public forms

The contact form and mailing-list box show Cloudflare Turnstile's "Verify you are human" checkbox, with no puzzles, once two Worker secrets are set (`app/lib/human-check.server.ts`). To set it up:

1. In the Cloudflare dashboard, in the Limicon account, open **Turnstile** and add a widget in **Managed** mode, with the hostname people visit: `limicon-app.limicon.workers.dev`, and `limicon.org` once it points here.
2. Save its two keys: `npm run secret:put TURNSTILE_SITE_KEY`, then `npm run secret:put TURNSTILE_SECRET`. The check appears once both are set.
3. On the live site, join the mailing list and send a contact message.

The site key is public; the secret isn't. Removing either secret turns the check off. If Cloudflare can't confirm an answer, the form refuses it and the contact form still offers team@'s address.
