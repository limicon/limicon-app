# Local development

How to run limicon-app on your own computer, with a local Supabase in Docker standing in for the hosted database and sign-in.

## What you need

- Node.js 26 or later
- Docker Desktop, running
- git

The Supabase CLI and Cloudflare's CLI come with the project's packages, so `npx supabase` and `npx cf` work after `npm install`.

## First run

1. `npm install`
2. `npm run db:start` starts Supabase in Docker and applies the migrations in `supabase/migrations/`. The first run downloads several gigabytes of images.
3. `cp .dev.vars.example .dev.vars`, then set `SUPABASE_PUBLISHABLE_KEY` to the **Publishable** key that `npx supabase status` prints.
4. `npm run dev`, then open http://localhost:5173.

## Day to day

| Command | What it does |
|---|---|
| `npm run dev` | Runs the app at http://localhost:5173, reloading on changes. |
| `npm run db:start` / `npm run db:stop` | Starts or stops the local Supabase. Data survives a stop. |
| `npm run db:reset` | Wipes the local database and reapplies every migration. |
| `npx supabase migration new <name>` | Creates an empty, timestamped migration file. |
| `npm run typecheck` | Checks types, after regenerating the Worker's and the routes' types. |
| `npm test` | Runs the tests. The database tests need the local Supabase running. |
| `npm run test:coverage` | Runs them and writes what they cover to `coverage/`. |
| `npm run test:e2e` | Builds the app and runs the Playwright tests in `e2e/` against it in Chromium, at http://localhost:4173. Starts the local Supabase if it isn't running, and stops it afterwards. To record a failure for Playwright's trace viewer, add `-- --trace on`. Run `npx playwright install chromium` once first. |

Run one e2e suite at a time in a folder. Every run there shares `.cloudflare/`, `test-results/` and port 4173, and locally Playwright reuses a server already on that port. An overlapping run can replace the files another run's server is using, so pages show but don't respond to clicks, or remove its traces. First check that `lsof -nP -iTCP:4173 -sTCP:LISTEN` prints nothing, and that no other agent is building or testing there.

The e2e suite refuses to start unless the app it's testing uses the local Supabase, since its made-up sign-ups would otherwise create accounts and send email on the hosted one. If it refuses, check `SUPABASE_URL` in `.dev.vars`.

Each run deletes the accounts it made, with their sessions and posts, when it ends. A run stopped partway leaves them behind, so every run also starts by deleting test accounts (`e2e-…@example.com`) more than a day old. Accounts you make by hand stay.

`npx supabase status` lists the local addresses, including Mailpit, which catches every email the local Supabase sends, at http://127.0.0.1:54374. Every local port sits 50 above Supabase's default, so limicon's stack can run alongside another project's local Supabase.

Studio, Supabase's database browser, is off in `supabase/config.toml`. It's the heaviest local service, and when it misses its health check `supabase start` stops everything. To use it, set `enabled = true` under `[studio]` and restart; it then runs at http://127.0.0.1:54373.

## How the pieces connect locally

- **Settings** for local runs come from `.dev.vars`, and only the names `cloudflare.config.ts` lists reach the app. The hosted Supabase's address is only in builds made with `npm run build:hosted`, for deploys, so without a `.dev.vars` nothing local can sign anyone in.
- **Pages and server code** run in Cloudflare's Workers runtime through its Vite plugin, so local behaviour matches production.
- **Data** goes through the `HYPERDRIVE` binding in `cloudflare.config.ts`. Locally, its `dev.connectionString` points straight at the Supabase database on port 54372, with no Hyperdrive in between, so there's no read cache.
- **Sign-in** uses the local Supabase API on port 54371. Sign-in emails land in Mailpit, not a real inbox. Their template, `supabase/templates/sign-in.html`, loads when Supabase starts, so restart it after changing the template.
- **Uploads** go to the `MEDIA` R2 binding, which is kept on disk under `.cloudflare` locally, so local images never reach the hosted bucket.
- **Admin access** locally: sign in, then give your account the Admin role in the local database: `insert into public.admin_permissions (profile_id, permission) select id, 'full' from auth.users where email = '<your address>';`, run with `docker exec supabase_db_limicon-app psql -U postgres -c "<sql>"`.

## Google sign-in

Off locally; sign in by email instead. To test Google sign-in itself, create a separate development client in Google Cloud, so the live site's secret stays off developers' computers. Put that client's ID and secret in `supabase/.env` as `SUPABASE_AUTH_EXTERNAL_GOOGLE_CLIENT_ID` and `SUPABASE_AUTH_EXTERNAL_GOOGLE_SECRET`, set `enabled = true` under `[auth.external.google]` in `supabase/config.toml`, restart Supabase, and set `GOOGLE_SIGN_IN_ENABLED=true` in `.dev.vars`. The client needs `http://127.0.0.1:54371/auth/v1/callback` as an authorised redirect URI.
