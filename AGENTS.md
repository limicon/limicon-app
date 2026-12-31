# AGENTS.md

Guidance for AI coding agents working in this repository. Claude Code reads it through `CLAUDE.md`.

## Project

limicon-app is limicon's application: React Router 8 in TypeScript, on Cloudflare Workers placed in `aws:us-east-1`, with Supabase for Postgres, sign-in and storage. Server code reaches Postgres through Hyperdrive and checks permissions itself; row-level security stays enabled with no policies. The Technology section of `docs/Limicon Platform PRD.md` records the stack.

- React Router guidance matched to the installed version is in `.agents/skills/react-router/` and `node_modules/react-router/docs/`. Prefer them to remembered examples from older versions.
- Data access runs only in server code (`*.server.ts`, loaders, actions), through the request's `db()` from `servicesContext`. Every query checks the signed-in member's permissions itself.

## Documentation

- Project documentation lives in `docs/`.
- Doc files are mostly named `<type>-<name>.md`. The types are:
  - config: usage and configuration of external platforms, tools, or frameworks
  - feature: requirements, design and implementation of the app's features
  - process: guides for how to do development tasks
  - reference: descriptions of other external codebases or sources that limicon-app can take inspiration from
  - selection: comparisons of candidate platforms, services or frameworks for one part of the stack
  - strategy: more abstract or cross-cutting specifications
- When you add, rename or remove a doc, update the table of contents below. Keep the docs and this file in sync with changes.

### Docs table of contents

Each entry names the work that calls for reading the doc.

- [`devjournal.md`](docs/devjournal.md): catching up on significant code changes and architectural decisions, or adding an entry.
- [`Limicon Platform PRD.md`](docs/Limicon%20Platform%20PRD.md): what the app must do, for whom and when: requirements, roles, phases, data model and the chosen stack.
- [`config-cloudflare.md`](docs/config-cloudflare.md): who can open the hosted app, the Worker and Hyperdrive settings, or CI's Cloudflare deploy token.
- [`config-github.md`](docs/config-github.md): GitHub settings, branch protection, CI, Dependabot.
- [`config-googlecloud.md`](docs/config-googlecloud.md): the Google sign-in client, the Google Calendar client, the client for admins' own calendars, their secrets, or Google's test users.
- [`feature-analytics.md`](docs/feature-analytics.md): tracking feature usage and drop-off: the events the app records (page views, the Members area's views on phones and computers), adding one, the Record statistics switch, privacy and retention, daily totals, and the console's Insights pages (summary, needs attention, weekly charts, features, funnels, coming back, where registrations come from, sessions offered and wanted, community, forms, small groups, downloads), with what's still planned.
- [`config-postmark.md`](docs/config-postmark.md): sending email: setting up Postmark, Supabase's sign-in email through it, newsletters and unsubscribes, the tracking webhook, or Postmark's limits.
- [`config-supabase.md`](docs/config-supabase.md): changing the hosted database, the Data API, connection pooling, sign-in email, or the database password.
- [`feature-admin-console.md`](docs/feature-admin-console.md): the admin console at `/admin`: who can open it, its pages, Limicon Events (each year's event, creating the next one, making it live), the Organizing Team's Calendar (events, repeating, guests, Google invitations, showing Limicon's, Liminal's and one's own calendar), the Organizing Team's Discussions (posts, comments, what's new, ignoring, making tasks), each person's Settings (email notifications, scheduled updates, badges, signature), the Tasks to-do lists (Urgent tasks, status, responsible people, tagging in comments, flagged emails), Discussions, the Emails page's tabs: the team inbox (replies, forwards, assigning, flags, who sees which subjects, Admin-only emails, groups), campaigns (groups, templates, preview, unsubscribes, open and click tracking) and automations (editing the automated emails' wording, their tracking), the website builder, the public site's footer, its Contact the Organizing Team form, the home page's Join the Mailing List box, the Mailing list page, the site's theme (colors and fonts) and the console's own colors, editing the members' forms (rewording, hiding, deleting Incident Report questions and built-in sections, Required field, added questions including Tag admins, and conditional sections), managing users and admins, deactivation, and the FAQ.
- [`feature-calendaring.md`](docs/feature-calendaring.md): getting sessions onto members' own calendars: the Google Calendar sync, subscribing and invites on RSVP, the Organizing Team's events on Google, or ICS feeds and add-to-calendar links.
- [`feature-community.md`](docs/feature-community.md): the Members area's Community Discussions page: members' posts, the Photos tab, backgrounds and formatting, emoji reactions, comments and replies, pictures and GIFs, @mentions and @everyone, search, notifications and the bell, private chats and group chats, Code of Conduct reports, or the profile picture menu.
- [`feature-content.md`](docs/feature-content.md): the Members area's Content page, its playlist and session cards, the Submit your session content form, uploading recordings and files, or who sees a recording.
- [`feature-incident-reports.md`](docs/feature-incident-reports.md): the Members area's Incident Report form, its questions, who can read reports (private reports and tagged admins), or addressing them in the console. Also read it when the Code of Conduct changes.
- [`feature-liminal-calendar.md`](docs/feature-liminal-calendar.md): Liminal Calendar, the year-round calendar at liminalcalendar.com that runs on this app: the "continues beyond Limicon" checkbox and Offered Year Round label, Liminal's site, members, hosts and admins, its Google calendar, or sending visitors there between Limicons.
- [`feature-network-map.md`](docs/feature-network-map.md): the Members page's Members, Network map and My matches tabs, sharing connections, saving matches for the day, or messaging from the directory. Being built in steps, with the plan for the rest.
- [`feature-phone-app.md`](docs/feature-phone-app.md): LIMICON as an app on a phone's Home Screen: its icon, where it opens, signing in with an emailed code; and phone notifications for members and admins, the Email and Phone checkboxes in Settings, or `PUSH_KEY`.
- [`feature-profiles.md`](docs/feature-profiles.md): members' profiles, their bio, music, links and keywords, RSVPs, recent activity, All members and its Filter, View my matches, the AI matching opt-out, or member Settings, including the time zone, email notification choices and Deactivate my account; also each member's experience of the Members area (Simple, Dreamy, Immersive, the slider) and the Members home dashboard's boxes, including Co-Creation Meeting Input.
- [`feature-sessions.md`](docs/feature-sessions.md): hosting sessions, session times and time zones, the session lifecycle, repeating sessions, the alert for overlapping sessions, the schedule and its live updates, session type colors, RSVPs, who gets the meeting link, the Join link and attendance, hosts viewing and emailing their RSVPs and ticking off who came, My Schedule, double booking, or the Host Feedback and Harvest forms after a session, with drafts and voice notes.
- [`feature-stitchfest.md`](docs/feature-stitchfest.md): Stitchfest: the members' page, the application form, approving applications, the number beside Forms in the console's menu, or its date, time and description.
- [`feature-tickets.md`](docs/feature-tickets.md): registering and buying a ticket: the steps from contact info to the welcome tour, registering without an account, connecting an email after paying, the tour's text, the admins' preview of registration and editing its wording, returning attendees, the tier picker, Stripe Checkout, the webhook, or setting up Stripe's keys.
- [`feature-updates.md`](docs/feature-updates.md): the Members area's Announcements page: posts, saving, updating, deleting and bringing back templates, emoji reactions, comments and replies, and edited-comment notices.
- [`process-commit.md`](docs/process-commit.md): making a commit.
- [`process-deploy.md`](docs/process-deploy.md): how changes go live, a failed deploy or rollback, or deploying by hand.
- [`process-local-development.md`](docs/process-local-development.md): running the app and the local Supabase, migrations, tests, or turning on Google sign-in locally.
- [`reference-festival.md`](docs/reference-festival.md): designing or implementing a feature adapted from the Festival for Re-imagining the Economy platform, such as the session editor; it covers that platform's schema, forms, roles and integrations.
- [`reference-iswebapp.md`](docs/reference-iswebapp.md): borrowing stack choices, patterns or tooling from the IS Web App (`is-app`), such as Supabase auth and data access, profiles, deploys or CI.
- [`selection-database.md`](docs/selection-database.md): choosing the Postgres service and sign-in, deciding where permissions live, connecting the app to the database, or setting up test databases.
- [`selection-email.md`](docs/selection-email.md): choosing the email service for sign-in, notifications and newsletters, or whether one service sends both.
- [`selection-frontend.md`](docs/selection-frontend.md): choosing between React Router and Next.js, or setting up rendering, data loading and sign-in in either.
- [`selection-gif-search.md`](docs/selection-gif-search.md): GIF search, which is on hold: the services' costs, terms and privacy, and the draft questions for KLIPY.
- [`selection-hosting.md`](docs/selection-hosting.md): choosing or setting up hosting, logging and alerting.
- [`strategy-deployment.md`](docs/strategy-deployment.md): changing what a loader returns or what an action, form or `intent` accepts; or how open tabs learn of a new build: the build ID, `/version` and the new-version banner.
- [`strategy-security.md`](docs/strategy-security.md): adding a table, route, secret, webhook, upload or third-party grant; where secrets live; what's public; how dependency updates and security fixes arrive; or the known security gaps.
- [`strategy-testing.md`](docs/strategy-testing.md): deciding what kind of test to write, or how much of each.
- [`todo-lauren.md`](docs/todo-lauren.md): Lauren's own to-do list: adding, checking or ticking off the decisions and follow-ups waiting on Lauren.

## Writing

- Docs and code comments describe things as they are now and why they are shaped that way. Leave out past states, removed code, rejected alternatives and the conversation that produced them; git history keeps them. Tighten rationale comments rather than delete them.
- Commit and PR messages state the change and why it matters, without the path of discovery.
- Add a `docs/devjournal.md` entry for decisions teammates should know about.
- **AI attribution:**
  - Commits: a `Co-Authored-By:` trailer with the bare model name and version, no patch level or variant suffix such as "(1M context)".
  - No session links or session trailers anywhere, even when the agent's tooling supplies them.
  - PR bodies need no attribution footer added; the commit trailers cover them.
  - Issue bodies end with `🤖 Filed by <agent>`, and issue and PR comments with `🤖 Written by <agent>`, where `<agent>` is a link to the tool. For example: `🤖 Written by [Claude Code](https://claude.com/claude-code)`.

## Workflow

- Hold a dependency back with its group's `exclude-patterns` in `.github/dependabot.yml`, not a blanket `ignore`; remove the exclusion when its own PR goes green.

## Code

- Keep logic in small, side-effect-free modules in `app/lib/` with unit tests beside them, and keep routes, middleware and entry files as thin callers. Before writing new logic, look for code that already does the job, and share it.

## Testing

- A flake is a bug: find and fix the root cause. A re-run is evidence for a diagnosis, never the fix.

## Production safety

- Local runs use local services; a hosted one takes a deliberate opt-in. After changing configuration, environment handling or build tools, check which services the app points at before running anything that submits forms or writes.
- Never read `.env.prod` or other files holding live secrets, even through a redacting pipe. Ask whether a key is set, or run the script that loads the file.
- Smoke-test a script only in a safe mode: `--dry-run`, a cleared credential variable (`API_TOKEN= node …`), or a deliberately bad target. A loaded credential turns a destructive default into a real prod write.
- Run prod data operations one command at a time: state what it writes, wait for an explicit go-ahead, inspect the result before the next step. After a safety block, only an explicit "run it" authorizes a retry.
- A push or merge to `main` that passes CI migrates the hosted database and deploys ([`docs/process-deploy.md`](docs/process-deploy.md)), so it needs the same go-ahead as any prod write.
