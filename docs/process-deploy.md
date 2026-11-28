# Deploying

How changes reach the hosted app. [`config-cloudflare.md`](config-cloudflare.md) covers the Worker and its deploy token, and [`config-supabase.md`](config-supabase.md) the hosted database.

## Automatic deploys

Every push to `main` that passes CI goes live. The CI workflow's **Migrate and deploy** job runs after the test jobs pass: it applies the commit's new migrations to the hosted database with `supabase db push`, then runs `npm run deploy`. Migrations aren't yet required to work with the code already live, so the schema and the code that needs it go out together, seconds apart.

CI runs for `main` go one at a time, in push order. A newer push replaces a run still waiting, and its deploy applies the skipped commits' migrations too.

- **A failed deploy.** When the migrations applied but the deploy failed, the old code is serving the new schema. Fix the cause and re-run the job: `db push` skips migrations already applied. Re-run only the latest `main` run, since a deploy replaces the whole Worker.
- **Rolling back.** `npx wrangler rollback` restores earlier code but not the earlier schema, so after a migration that breaks the old code, fix forward with a new commit.
- **What's live.** `npx wrangler deployments list`, or the Worker's **Deployments** tab.

## Deploying by hand

For when CI can't deploy. Nothing checks the commit first, so run the tests.

1. `npx wrangler login` once per computer, choosing the Limicon account.
2. Check `git status`: the deploy builds the working tree, so uncommitted app changes, including another agent's in the same folder, would go live. Deploy from a tree that matches `origin/main`, apart from files outside `app/` such as tests and docs. When the folder holds other work, deploy from a clean copy instead: `git archive origin/main | tar -x -C <empty folder>`, with a link to this folder's `node_modules`.
3. Run `npx wrangler deployments list` to see what's live. Deploy `origin/main`'s latest commit, never an older one: a deploy replaces the whole Worker, so an older commit takes away whatever someone else deployed since.
4. Apply any new migrations first ([`config-supabase.md`](config-supabase.md) → Changing the hosted database).
5. `npm run deploy` builds the app and uploads it. The new version serves immediately.
