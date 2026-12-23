# Deploying

How changes reach the hosted app. [`config-cloudflare.md`](config-cloudflare.md) covers the Worker and its deploy token, and [`config-supabase.md`](config-supabase.md) the hosted database.

## Automatic deploys

Every push to `main` that passes CI goes live. The CI workflow's **Migrate and deploy** job runs after the test jobs pass: it builds the app, copies the build's files to storage for servers the deploy hasn't reached yet ([`strategy-deployment.md`](strategy-deployment.md#while-a-deploy-spreads)), applies the commit's new migrations to the hosted database with `supabase db push`, then uploads the build with `cf deploy`, Cloudflare's CLI. The upload replaces the Worker's settings with `cloudflare.config.ts`, including any changed in the dashboard, and keeps the Worker's secrets. Migrations aren't yet required to work with the code already live, so the schema and the code that needs it go out together, seconds apart.

CI runs for `main` go one at a time, in push order. A newer push replaces a run still waiting, and its deploy applies the skipped commits' migrations too. A run whose commit is no longer `main`'s latest skips its migrations and deploy, since the newer commit's run deploys it.

### Migration dates

`db push` won't apply a migration dated earlier than the newest one the hosted database has recorded. Before merging a pull request that adds a migration, update the branch from `main`. If `main` now has a newer migration, rename yours with a later timestamp, check it still works on top of the newer one, and run the tests again.

If an out-of-order migration reaches `main` anyway, its deploy fails at `db push`, before anything changes. Commit the migration renamed with a new timestamp; the next run applies it.

### Cron Triggers

After a push that adds or changes a Cron Trigger (`triggers` in `cloudflare.config.ts`), check that it runs: `npx cf observability tail --worker limicon-app` shows each run. It can take several minutes to start. If it doesn't, `npx cf workers triggers deploy --prebuilt --mode hosted` sends the triggers again without a new version of the app. That command reads the last build, so run it from a clean copy of the deployed commit, after `npm run build:hosted`.

### When things go wrong

- **A failed deploy.** When the migrations applied but the deploy failed, the old code is serving the new schema. Fix the cause and re-run the job: `db push` skips migrations already applied. Re-run only the latest `main` run: an older run's deploy skips, and re-running it while a newer run waits cancels the newer one.
- **Rolling back.** The Worker's **Deployments** tab in the Cloudflare dashboard has **Rollback** in each version's menu. It restores earlier code but not the earlier schema, so after a migration that breaks the old code, fix forward with a new commit.

`npx cf workers deployments list --worker limicon-app`, or the Worker's **Deployments** tab, shows what's live.

## Deploying by hand

For when CI can't deploy. Nothing checks the commit first, so run the tests.

1. `npx cf auth login` once per computer, with an account that can deploy to Limicon's.
2. Check `git status`: the deploy builds the working tree, so uncommitted app changes, including another agent's in the same folder, would go live. Deploy from a tree that matches `origin/main`, apart from files outside `app/` such as tests and docs. When the folder holds other work, deploy from a clean copy instead: `git archive origin/main | tar -x -C <empty folder>`, with a link to this folder's `node_modules`.
3. Run `npx cf workers deployments list --worker limicon-app` to see what's live. Deploy `origin/main`'s latest commit, never an older one: a deploy replaces the whole Worker, so an older commit takes away whatever someone else deployed since.
4. Apply any new migrations first ([`config-supabase.md`](config-supabase.md) → Changing the hosted database).
5. `npm run deploy` builds the app and uploads it. The new version serves immediately.
