# Security

How limicon-app keeps data and accounts safe, in one place: what guards each kind of request, where every secret lives, what's reachable without signing in, and the known gaps. Check a new feature against [When adding something](#when-adding-something).

Status: checked against the code on 2026-11-25.

## How access works

- **The database.** Only server code reaches Postgres, through Hyperdrive. Row-level security is on for every table with no policies, and the Data API is off, so nothing else can read the tables ([`selection-database.md`](selection-database.md), [`config-supabase.md`](config-supabase.md)). `supabase/tests/rls-backstop.test.ts` fails if a table lacks row-level security or gains a policy.
- **Who's asking.** Middleware in `app/middleware/services.server.ts` verifies the Supabase session on every request. Route middleware then gates each area:
  - `requireViewer`: signed in.
  - `requireMembership`: the Members area (ticket holders and admins), on its layout.
  - `requireAdmin`: the console, on its layout. Signed-in people without a role get a plain not-found.
  - `requirePrivilege(...)`: a console page that needs a role's privilege, or for Discussions the Organizing Team ([`feature-admin-console.md`](feature-admin-console.md)).
- **Private chats.** Only the people in a chat or group can read it in the app, and admins can't read other people's chats: `app/lib/chats.server.ts` is the only code that queries `chats`, `chat_group_members`, `chat_messages` and `chat_message_reactions`, always for the signed-in member, and none is in `change_log`. People added to a group see only messages from then on. Chat pictures follow the same rules (`app/routes/members/chat-pictures.ts`). Anyone with database access can still read them.
- **Phone alerts.** Messages are encrypted for the one browser they're for, so the push services carry them without reading them. The server posts only to the known push services' addresses, so a made-up one can't aim it elsewhere. Alerts show the start of a Discussions message on the device's lock screen.
- **Each object.** Loaders and actions check the viewer may see or change the specific row, such as a host editing only sessions they host.
- **Other sites' forms.** The session cookie is `SameSite=Lax`, so a form another site posts here arrives signed out. Sign-out is a form post too.
- **Where signing in goes on to.** Sign-in links and pages name the page to go on to (`next`, `join`), which anyone can edit, and Supabase emails a link to any page on the site for whoever asks with the public key. So the callback checks it when it's used: `allowedReturn` (`app/lib/sign-in-return.ts`) passes only listed Liminal Calendar pages and sessions' Join links.
- **What people write.** Rich text is stored as TipTap JSON, cleaned against an allowlist on save (`cleanRichText`), with `https:` links only. Nothing renders raw HTML.
- **What people upload.** Images and files are checked by size, extension and first bytes, stored in R2 under random keys, and served with the app's own content type and a sandboxing CSP (`app/routes/media.ts`). Session content files (`docs/feature-content.md`) are checked by extension and size only, since documents and recordings have no single first-bytes check; no web pages or SVGs are taken, and they're served the same way.
- **What browsers may do.** Every response carries security headers (`app/lib/security-headers.ts`), added by the root middleware, or by the server entry for addresses no route matches, which skip middleware. The CSP runs only the app's own scripts and inline scripts with the response's nonce, which React Router writes into the page (`app/entry.server.tsx`). No other site may frame the app. Form posts may go only to the app, Supabase and Google, the stops on sign-in's redirects. `npm run dev` leaves the CSP off for Vite's hot reloading; the e2e suite runs the built app with it.

## Secrets

The repository is public: no secret goes in it, `cloudflare.config.ts` included.

| Secret | Lives in | Reaches | Replacing it |
|---|---|---|---|
| Database password | Supabase, Hyperdrive's `limicon-db` configuration, and `SUPABASE_DB_URL` in GitHub's `production` environment | All data, past row-level security | [`config-supabase.md`](config-supabase.md) → Changing the database password, then `SUPABASE_DB_URL` |
| Cloudflare API token for deploys | `CLOUDFLARE_API_TOKEN` in GitHub's `production` environment | Deploying and changing the account's Workers, so running code with the Worker's secrets; routing any of the account's domains to a Worker; the account's KV and R2 storage; reading Workers logs and Hyperdrive settings; creating Pages projects, containers, Agents and Git-connected builds. Full list in [`config-cloudflare.md`](config-cloudflare.md) → Deploy token | Cloudflare's API token settings |
| Google sign-in client secret | Supabase's Google provider settings, and developers' `supabase/.env` for local Google sign-in | Acting as the sign-in client | [`config-googlecloud.md`](config-googlecloud.md) |
| Calendar client ID, secret and team@'s refresh token | Worker secrets | Reading and changing all of team@'s calendars | `npm run calendar:connect`; revoking the app under team@'s Google Account stops it ([`config-googlecloud.md`](config-googlecloud.md)) |
| Claude API key (`ANTHROPIC_API_KEY`) | Worker secrets | Spending Limicon's Claude API credit. AI search and My matches send Anthropic the profiles and locations of listed members who allow AI matching, never emails or links (docs/feature-profiles.md → Finding members) | The Claude Console's API keys page, then `npm run secret:put ANTHROPIC_API_KEY` |
| Workers AI token (`WORKERS_AI_TOKEN`) | Worker secrets | Running Workers AI models on Limicon's Cloudflare account, so spending on them. My matches sends it the profiles of listed members who allow AI matching, without names, locations, emails or links (docs/feature-profiles.md → My matches) | Cloudflare's API token settings (**Workers AI: Read** only), then `npm run secret:put WORKERS_AI_TOKEN` |
| Supabase secret API key (`SUPABASE_SECRET_KEY`) | Supabase, Worker secrets once one-click sign-in to Liminal Calendar is set up, and `.dev.vars` (the local Supabase's key only) | Acting as any account, through Supabase Auth's admin API; the Data API is off. The app uses it in one place: `signInAs` in `app/lib/liminal-handoff.server.ts`, after a one-time code checks out | Supabase's API key settings, then `npm run secret:put SUPABASE_SECRET_KEY` |
| Personal calendar client (`GOOGLE_PERSONAL_CALENDAR_CLIENT_ID`, `GOOGLE_PERSONAL_CALENDAR_CLIENT_SECRET`) | Google Cloud, Worker secrets | Decrypting the access to their own Google calendars that admins gave, free/busy times or read-only as each chose, which `personal_calendars` keeps encrypted (AES-GCM, tied to each person's row) | Add a new secret to the client in Google Cloud, set it with `npm run secret:put`, delete the old one; each admin connects again |
| Postmark Sign-in stream SMTP token | Supabase's SMTP settings | Sending through that one stream | [`config-postmark.md`](config-postmark.md) |
| Postmark server token (`POSTMARK_SERVER_TOKEN`), inbound address (`POSTMARK_INBOUND_ADDRESS`) and inbound webhook password (`POSTMARK_INBOUND_SECRET`), tracking webhook password (`POSTMARK_WEBHOOK_SECRET`) | Worker secrets | Sending from any limicon.org address on every stream; putting email into the team inbox; calling the app's webhooks | Postmark's server API Tokens tab, then `npm run secret:put POSTMARK_SERVER_TOKEN` ([`config-postmark.md`](config-postmark.md)) |
| Phone alerts key (`PUSH_KEY`) | Worker secrets, and `.dev.vars` (a local key only) | Sending notifications as Limicon to a device, for someone who also has the device's address and keys from the database | `node scripts/make-push-key.mjs`, piped into `npm run secret:put PUSH_KEY`; everyone then turns alerts on again ([`feature-admin-console.md`](feature-admin-console.md#phone-alerts)) |
| Stripe secret key (`STRIPE_SECRET_KEY`), webhook signing secret (`STRIPE_WEBHOOK_SECRET`) | Worker secrets, and `.dev.vars` (test mode only) | Opening, reading and closing Checkout pages (the hosted app's key is restricted to Checkout Sessions: Write, since the Stripe account belongs to another business); calling the app's webhook | Stripe's dashboard, then `npm run secret:put` ([`feature-tickets.md`](feature-tickets.md)) |

Public by design: the Supabase URL and publishable key, and the calendar ids.

## Accounts

The services above sit in Limicon's Cloudflare account, Supabase organization, GitHub organization and Google organization. team@limicon.org owns the Google Cloud project and both calendars, holds the calendar sync's grant, and owns Postmark. Anyone who can deploy the Worker can run code that uses its secrets, and every push to `main` that passes CI deploys, so anyone who can push or merge to `main` can too. GitHub's `production` environment gives the deploy secrets only to jobs running on `main`.

## Reachable without signing in

- The public website, including sign-in and its callback. Everything under `/members` and `/admin` needs an account. A session's Join link (`/members/schedule/:id/join`) sends visitors to sign in first; signed in, it redirects to the meeting's address only for the session's hosts and members with a place. No page or invite carries that address itself ([`feature-sessions.md`](feature-sessions.md#attendance)).
- Liminal Calendar's calendar and event pages (`/liminal`, `/liminal/events/:id`), with titles, times, hosts' names and descriptions of published year-round sessions. Meeting links and venue details show only to people going and hosts. RSVPing, My events, Add an event and View members need an account, and each checks its Liminal role. View members shows every account's name, join date and role and email to the Liminal Calendar Manager and Limicon admins ([`feature-liminal-calendar.md`](feature-liminal-calendar.md)).
- `/media/<key>`: uploaded images and files, to anyone with the address. Keys are random UUIDs, so addresses can't be guessed, but a shared one works for anyone. Voice notes aren't served there: `/members/feedback/voice/...` gives them only to their author and admins. Profile songs aren't either: `/members/music/...` plays them only to members, while they're on a current member's profile, and before that only to their uploader. Nor are chat pictures: `/members/chats/pictures/...` shows them only to people who can see the message, and their uploader. Nor are session content files: `/members/content/files/...` gives them to members once a submitted form shares them, keeps a "Session participants only" recording to its hosts and the people who came, admins included, and shows anything else only to its uploader and admins. Pictures on Community posts and comments, and Updates comments, are at `/media/`.
- `/liminal/handoff/start`, `/liminal/handoff` and `/auth/handoff`: one-click sign-in to Liminal Calendar. A code is made only on Limicon's address for someone signed in there, goes only to Liminal's address, works once within a minute, and only in the browser whose cookie asked for it (`liminal_handoffs` keeps hashes, never codes). It signs in an ordinary account; admin roles are still checked on each request.
- `/version`: the live build's ID, which is the time it was made ([`strategy-deployment.md`](strategy-deployment.md)).
- `/stripe/webhook`: Stripe's payment notices. It answers 503 until `STRIPE_WEBHOOK_SECRET` is set, then accepts only calls carrying Stripe's signature from the last five minutes ([`feature-tickets.md`](feature-tickets.md)).
- `/contact`: the footer's contact form, which emails team@ only, from team@, with the sender's address as Reply-To. Anyone can send, so a sender's address isn't checked ([`feature-admin-console.md`](feature-admin-console.md#the-footer)).
- `/mailing-list`: the home page's Join the Mailing List box. It adds an address and answers the same whether it was new, so it reveals nothing about who is on the list.
- `/postmark/inbound`: email to the team inbox's reply address. It answers 503 until `POSTMARK_INBOUND_SECRET` is set, then accepts only posts carrying that password, and files each message once ([`config-postmark.md`](config-postmark.md#inbound)). Mail is stored and shown as plain text, never as HTML.
- `/postmark/events`: Postmark's deliveries, bounces, spam complaints, opens, clicks and subscription changes for campaigns and automations. It answers 503 until `POSTMARK_WEBHOOK_SECRET` is set, then accepts only posts carrying that password, keeps each event once, and drops events about email the app has no record of ([`config-postmark.md`](config-postmark.md#tracking)).

The Cron Trigger has no address; only Cloudflare starts it.

## Dependencies

Every way a dependency version changes keeps a 3-day quarantine on new releases, since compromised releases are usually pulled within that time.

- **`.npmrc`** skips versions published in the last 3 days (`min-release-age=3`), and fails an install when a dependency's install scripts aren't listed in `package.json` `allowScripts`.
- **Dependabot version updates** (`.github/dependabot.yml`) propose bumps weekly, once a release is 3 days old (`cooldown`).
- **Dependabot security updates are off.** `cooldown` doesn't apply to them, so they would propose releases hours old. Dependabot alerts stay on, and so do malware alerts, for a dependency version that is known malware.
- **The critical fast lane** is the one exception: a Dependabot rule opens a fix PR straight away for a critical alert in a runtime dependency ([`config-github.md`](config-github.md) → Security).
- **The weekly `npm audit fix` PR** (`.github/workflows/npm-audit-fix.yml`, Tuesdays) fixes advisories whose fix is in range of the parent package, through `.npmrc`. That includes development-only ones, whose alerts Dependabot dismisses on its own because the repo is public. It opens only when it clears an advisory. Approve its CI with **Approve workflows to run**, and check its version table for downgrades.
- **Advisories left over** need a major bump or an upstream release. `npm ls <package> --omit=dev` shows whether one reaches the deployed Worker; if it's empty, the advisory affects only local development, tests and builds.

## Known gaps

Most pressing first.

- **The session cookie is readable by page scripts.** `@supabase/ssr` sets `httpOnly: false` by default, and the app keeps it, which matters if a script injection ever gets through. The app has no browser Supabase client, so `httpOnly: true` may work; check sign-in and refresh with it.
- **An emailed sign-in link signs in whoever opens it, in any browser.** A forwarded link, or one someone else sends or posts from their own site, signs the opener into that account. Tying links to the browser that asked would close it, at the cost of links opened on another device.
- **Removed photos stay served.** Replacing or removing a profile picture or session photo changes the key in the database but leaves the file in R2, at the same address, cached for a year. A replaced event image is deleted, and so is a profile song that's replaced or removed. Songs uploaded but never saved stay in R2, where only their uploader can play them. Pictures taken off or deleted with Community posts and comments, or Updates comments, stay at their addresses, which reports and the archive link to. Chat pictures uploaded but never sent stay in R2, where only their uploader can see them. Voice notes that were sent are kept on purpose, for the archive, and play only for their uploader and admins.
- **The archive keeps personal data with no end date.** `change_log` copies names, email addresses, private notes, members' edited and deleted posts, comments, registration answers (postal addresses included) and Host Feedback, and nothing removes old entries. The Privacy Policy should tell members that the team keeps what they delete. The app only deactivates accounts, which keeps their data. Members can deactivate their own, and the Privacy Policy doesn't yet say that their data is kept. Deleting an account in Supabase leaves its copies in `change_log`, so a request to erase someone's data has to clear both. How the team handles those requests isn't decided.
- **Hosts can read their attendees' emails.** Email RSVPs gives a session's hosts and co-hosts the sign-in email of everyone going, whatever each member chose under "Show my email address on my profile". BCC hides addresses from the other attendees, not from the host. `/members/schedule/:id/rsvps` checks hosting on every call, and Limicon accepts that hosts see these addresses. The Privacy Policy must say so before the site opens to members; it doesn't yet.
- **The calendar grant covers all of team@'s calendars.** A narrower scope, such as `calendar.app.created`, might cover what the sync needs; unconfirmed.
- **The production Google sign-in secret sits on developers' machines** for local Google sign-in. A separate development client would keep it off them.
- **`calendar:connect` doesn't fully hide the client secret.** Its input hiding let the first characters, `GOCSPX-`, show in the terminal. That prefix is the same for every Google client secret, but the hiding can't be relied on until it's fixed. Run it where nobody else can see the screen, and don't share its output.
- **The calendar refresh token expires after six months unused.** The sync calls Google only when something is queued, so a quiet off-season could break it until `calendar:connect` runs again.
- **The contact form and mailing-list box aren't rate limited.** Only a hidden field stops bots, so a determined one could fill team@'s inbox, use up Postmark's monthly emails, or add strangers' addresses to the list, since joining sends no confirming email. Cloudflare Turnstile or a rate limit would stop that.
- **Member searches aren't rate limited,** by choice. Each one is a Claude API call paid by Limicon, so a member could run up the bill. Searches use a low-cost model, and only a spend limit set in the Claude Console caps the total.
- **Postmark doesn't sign webhooks.** Each has a password in its address, checked by the Worker; anyone holding it could post made-up opens or unsubscribes.

## When adding something

- **A table** has row-level security on and no policies; the backstop test catches a miss. If admins manage its rows, add it to the `log_change` triggers (see [`feature-admin-console.md`](feature-admin-console.md#the-archive)) so its changes are archived. `feedback_drafts` stays out of them, since only its author may read a draft, and so does `site_page_drafts`, since each autosave would be an entry; the page is archived when it's published. `change_log` holds copies of deleted rows, private notes included, so only the admin-only Archive page reads it.
- **A route** outside the Members and admin layouts declares its own middleware, as the admin CSV and upload routes do. A console page names its privilege with `requirePrivilege`. Its loader or action checks the specific object, not just the area.
- **A secret** goes in Worker secrets or the platform that uses it, and gets a row in [Secrets](#secrets).
- **A webhook** authenticates every call (Stripe's signature, Postmark's password), and handles the same event arriving twice.
- **User-written content** goes through an allowlist cleaner such as `cleanRichText`, never raw HTML. Anything that reaches a style attribute, such as the page editor's colors (`cleanColor`) or the theme (`cleanTheme`), is kept to numbers, hex colors and listed names.
- **An upload kind** checks type by first bytes and is served with the app's own content type.
- **Anything from another site**, such as a script, an embedded frame, a font, or a form post that leaves the app (Stripe Checkout's redirect is one), gets its address added to the CSP in `app/lib/security-headers.ts`, or the browser blocks it.
- **A Google or other third-party grant** asks for the narrowest scope that works, and its config doc names the account that holds it.
