# Analytics

How the Organizing Team will learn which features members use, where people drop off, and what to improve: the questions to answer, where each answer comes from, what the app records, and the admin console pages that show it. It extends the Overview page ([`feature-admin-console.md`](feature-admin-console.md)) and carries out PRD CON-3, general participation statistics, which stay apart from the contribution log (CON-1, CON-2).

Status, 2026-12-22: **recording is built, and Lauren turned it on before registration opened.** The Privacy Policy needs to cover it before registration opens. The [events](#event-catalogue), the switch, the opt-out, the daily totals and deletion work, following the recommendations under [Decisions](#decisions-for-the-team), and an admin turns recording on with **Record statistics** on the console's Limicon page once the Privacy Policy covers it. The first [Insights pages](#the-admin-pages), Summary, Features, Registration, Sessions, Community and Forms, are built, with the `insights` privilege and the stored funnel totals. What [isn't built yet](#not-built-yet) is still the plan. Figures marked *(proposed)* or *(estimate)* are starting points.

## Summary

- **Most answers are already in the database.** Registrations, RSVPs, sessions, posts, forms and profiles are rows with times on them. The first console pages read those and record nothing new.
- **The gaps are what leaves no row:** pages opened, forms started or refused, searches, and the view of the Members area on screen. One table, `analytics_events`, holds those.
- **The console's Insights section** has Summary, Features, Registration, Sessions, Community and Forms, each with a team filter and download, and all but Summary with a date range.
- **Everything stays in Limicon's own database,** unless the team chooses [a provider](#build-it-ourselves-or-use-a-provider). No third-party tracker, no cookie, no recording of what people write or search for. Raw events are deleted after the edition, and daily totals without identities remain.

## Questions to answer

Each page and event exists to answer one of these. A new event needs a question here first.

| # | Question | What the team could change |
|---|---|---|
| Q1 | Where do people stop between opening the tickets page and holding a ticket? | Form length and wording, sign-in help, prices text, follow-up emails |
| Q2 | Do ticket holders come into the Members area, how soon, and do they come back? | Welcome email, Members home |
| Q3 | Where do hosts stop between opening Host a session and a published session with a meeting link? | Guidelines length, editor fields, host reminders |
| Q4 | How do members get from the schedule to a session: browse, filter, RSVP, join? | Layouts, filters, default view |
| Q5 | Which session types and times are wanted, and which are oversubscribed? | Advice to hosts, scheduling gaps |
| Q6 | Is Community a conversation, or a few people posting? | Prompts, notifications, hosting the space |
| Q7 | Do Announcements and notifications reach people? | Posting rhythm, email |
| Q8 | Do people finish Host Feedback and Session Participant Feedback? | Questions, timing, reminders |
| Q9 | Which features does nobody use? | Simplify, explain or remove them |
| Q10 | Which view of the Members area do people use, on phones and on computers? | Which views get the work, and the one people start with |

## How drop-off is measured

- **A funnel** is an ordered list of steps. A person counts at a step when they've reached it and every step before it, in the same edition.
- **Step conversion** is the people at a step divided by the people at the step before. **Drop-off** is the people who reached the step before and stopped there, divided by the same number.
- **A window** decides when someone has stopped rather than not yet continued, counted from when they reached the step: 7 days for registration, 14 for hosting a first session, and for attending until 7 days after the edition's last day, or after the session for its harvest *(proposed)*. People still inside it are **in progress**, shown apart from those who stopped, so a busy registration day doesn't look like a problem.
- **Someone who skips a step isn't a drop-off.** Comp tickets need no checkout, so comped people are left out of the registration funnel's steps and show on their own line. Joining needs no RSVP, so RSVPs show beside the attending funnel rather than as a step in it. Hosts of in-person sessions skip the meeting link.
- **People, not clicks.** Rates count distinct people. Totals such as page views stay beside them as detail.
- **Active** means a ticket holder opened a page of the Members area, which anyone who RSVPs, posts or sends a form has done. Members who aren't counted are left out of both sides of the share. **Weekly active** counts distinct people over 7 days; daily counts can't be added up to make it.
- **Adoption** of a feature is the people who used it divided by the people who could. Who could differs: every member for Community, accepted hosts for the editor, owed forms for the forms.
- **Team members are left out of rates by default.** People holding any role open pages to check them. A filter puts them back.
- **Small groups.** Every rate shows its counts ("14 of 22"). A rate on fewer than 10 people shows only the counts, and a breakdown hides groups under 5 people *(proposed)*.
- **2027 is the first edition whose use is analyzed**, though Limicon has used technology before. There's no earlier figure to compare it with, so its figures are the starting point for 2028.
- **Editions compare by distance from the event**, such as 30 days before the first day, since calendar dates move each year. Days and weeks are Toronto's, where the team works.

## Funnels and measures

**Now** means existing tables answer it. **Event** means it needs the named event from [the catalogue](#event-catalogue).

### Registration (Q1)

| Step | Where it comes from | Available |
|---|---|---|
| Opened the tickets page | `page_viewed` on `/tickets`, as a count without identities | Event |
| Asked to sign in | `sign_in_requested` count, by method | Event |
| Saved their answers | Earliest `registration_answers.answered_at` for the edition, or `guest_registrations.created_at` without an account | Now |
| Started checkout | `orders` in `change_log` | Now |
| Paid | `orders.completed_at`, or holding a ticket | Now |
| Holds a paid or comp ticket | `tickets` | Now |
| Opened the Members area | `page_viewed` under `/members` | Event |

Steps before the first saved answers are counts without identities, with [limits](#from-visitor-to-account-what-cant-be-measured) on what they can show. Alongside: time between steps; which fields refuse the form (`form_rejected`); sign-in links that fail; tiers chosen; and how people say they heard about Limicon, which is free text and shown only as counts, sorted by the words in it.

### From visitor to account: what can't be measured

**This plan can't say what share of the people who come to the website create an account.** Answering that means recognizing one person across pages and days, and linking them to the account they later create. That needs a cookie or similar identifier kept in their browser, and this plan uses none. Everything in Insights about individual people starts once they have an account.

| Question | Without cookies | With a consented cookie |
|---|---|---|
| How many times was a page opened? | Yes, by visitors whose browser runs scripts | Yes, the same |
| How many different people came? | No: one person returning five times looks like five | Roughly: each browser counts once, and only those who consent |
| How many accounts were created? | Yes, from `profiles` | Yes |
| What share of visitors created an account? | No, only the ratio below | Roughly, for those who consent |
| Which pages or sources did people who signed up come through? | No, only sources and pages in total, and what people say at registration | Roughly, for those who consent |
| Where did one visitor stop before signing up? | No | Roughly, for those who consent |

**What Insights shows instead** is a ratio of totals, such as "1,200 arrivals and 90 new accounts this week: 7.5 accounts per 100 arrivals" (made-up numbers). An arrival is a signed-out `page_viewed` on a public page that didn't come from another Limicon page, so it counts visits, not people. The label is **Accounts per 100 arrivals**, never "conversion rate", and it's worth reading as a trend. It's lowered by returning visitors, by members who are signed out, and by reloads, and it's thrown off by visitors whose browser blocks or doesn't run scripts. It also can't be matched by date, since someone may visit one week and sign up the next. An account here means one that has signed in at least once.

**What a cookie would cost:** a consent banner where the law asks for one, Privacy Policy wording, and figures covering only the people who accept, who may differ from those who don't. It would still count one person on a phone and a laptop twice. An outside provider faces the same limit: run without cookies, it can't reliably link a visitor's earlier days to their account.

**Cookieless middle ground:** some tools estimate daily visitors by hashing each visitor's address and browser with a key that changes each day. That counts people within a day but can't follow them to the next, and it processes IP addresses, which this plan [doesn't](#never-recorded), so it would need its own privacy check.

### Coming back (Q2)

Ticket holders who have never opened the Members area; days from ticket to first visit; weekly active members, as a share of ticket holders; and how many come in again in each of the six weeks after their first. Needs `page_viewed`.

### Hosting (Q3)

| Step | Where it comes from | Available |
|---|---|---|
| Opened Host a session | `page_viewed` on `/members/host` | Event |
| Accepted the guidelines | `host_guideline_acceptances.accepted_at` | Now |
| Saved a session | `sessions.created_by`, `created_at` | Now |
| Published one | The first published `sessions` row or change in `change_log` | Now |
| Had a meeting link when it started | `meeting_link` in the session's last `change_log` row before `starts_at`, or today's value if it has none; not asked of in-person sessions | Now |
| Sent Host Feedback | `host_feedback.submitted_at` | Now |

Alongside: drafts untouched for 14 days; publish attempts refused, by field (`form_rejected`); days from draft to published; sessions taken off the calendar. A repeating session counts once, by `series_id`, in per-host rates, and once per date in session totals.

### Attending (Q4, Q5)

| Step | Where it comes from | Available |
|---|---|---|
| Opened the schedule | `page_viewed` on `/members/schedule` | Event |
| Opened a session's page | `page_viewed` with that session | Event |
| RSVPed (beside the funnel, not a step) | `session_rsvps`, plus cancelled ones from `change_log` | Now |
| Followed the Join link | `session_attendance.joined_at`, where `marked_by` is null | Now |
| Sent Session Participant Feedback | `session_harvests.submitted_at` | Now |

Alongside, by type, weekday and hour: sessions offered, RSVPs per session, cancellations and how long before the start, and the hosts' own count in `host_feedback.participant_count`. Filters and layouts used come from `schedule_filtered`.

**Following the Join link is the nearest measure of attending.** Members only ever get the app's own Join link, calendar invites included, so every way in is counted. It records people with a place who follow it from 15 minutes before the start until the end, once each; hosts and in-person sessions aren't in it. People a host ticks off have `marked_by` set, so the two can be told apart ([`feature-sessions.md`](feature-sessions.md#attendance)).

### Community, Announcements and notifications (Q6, Q7)

Now: posts, comments, replies and likes over time; members who have ever posted, commented or liked; the share of posts from the five most active members, as a figure without names; posts without a reply after 48 hours; time to first reply; notifications read and time to read.

Event: members who read without posting, and how many opened Announcements after each post.

Two limits. Opening Notifications marks everything read, so "read" means seen in the list; a visit to the post is a `page_viewed`. And `update_last_seen` keeps only each member's latest visit, so it can't show who saw a past post.

### Feedback forms (Q8)

Owed (as `app/lib/feedback.server.ts` counts it), opened (`page_viewed`, whose `form` says which of a session's forms it was), refused (`form_rejected`), sent, and time from the session's end. Responses themselves belong to FRM-5's page, not to Insights.

### Features (Q9)

One table, a row per feature: who could use it, who has, adoption, weekly use and its change from the week before. Pages of their own, such as Content, Network map, My matches and Chats, count by `page_viewed`.

| Feature | Counts as used | Available |
|---|---|---|
| Profile | A headline, bio, picture, link or keyword is filled in | Now |
| Project on a profile | A `profile_projects` row | Now |
| Schedule layout | `profiles.schedule_layout` is set | Now |
| My Schedule, Hosting view | `schedule_filtered` with that view | Event |
| Search and filters | `schedule_filtered` with a filter | Event |
| Time zone picked | `profiles.time_zone` is set | Now |
| Calendar invites | A current `calendar_events` row for the member | Now |
| Calendar subscription | `calendar_subscribe_chosen` (asked to; the app can't see whether they finished) | Event |
| Members page's Filter | `member_search` | Event |
| Profiles opened | `page_viewed` on `/members/people/:profileId` | Event |
| Voice note | `session_harvests.voice_note_key` | Now |
| Repeating sessions, co-hosts, session photo | `series_id`, `session_hosts`, `sessions.image_key` | Now |
| Email choices | `profiles.email_notify` differs from the default | Now |

### Views of the Members area (Q10)

**Phones and computers are always counted apart.** Phones aren't offered Immersive, so one figure for everyone would make it look less popular than it is. `page_viewed` carries the view on screen and the screen's width, and `experience_chosen` records each choice with the screen it was made on.

- **A phone is a screen up to 700 pixels wide** (`PHONE_QUERY` in `app/lib/experience.ts`), the same rule that takes Immersive off the slider. Everything wider counts as a computer, tablets and phones held sideways included, since those are offered all three.
- **The view counted is the one shown.** A member who chose Immersive on a computer counts under Dreamy on their phone, because that's what they see there. `profiles.experience` keeps only the latest choice, without the screen, so it can't answer this.
- **Members who haven't chosen yet** count under no view.
- **Totals** never combine the two: they are kept as `view:dreamy:phone`, `view:dreamy:desktop` and so on. Compare views within one kind of screen.

## What the database can't tell yet

Known traps for anyone writing these queries:

- **An account isn't a sign-in.** Supabase normally creates the `auth.users` row when someone asks for an email link, and the trigger adds a profile, before they open it. The Overview's Accounts figure would then include people who never signed in, so the funnel counts "signed in at least once" separately. The local Supabase has email confirmation off (`enable_confirmations` in `supabase/config.toml`), so there asking for a link marks the account as signed in at once and nobody stops at that step. Unconfirmed: how the hosted project behaves, which depends on its own setting.
- **A restarted checkout overwrites the first.** `startOrder` reuses a person's pending order and resets its `created_at`. `change_log` keeps each start: an insert, or an update that changes `created_at` while pending. A checkout Stripe refuses rolls back and leaves nothing.
- **Cancelled RSVPs are deleted.** `change_log` holds each deleted row. It's the member's own cancellation when `actor_id` is the RSVP's `profile_id` and the transaction logged no `sessions` or `session_hosts` change; otherwise the session was taken off the calendar, or they became a co-host.
- **Unlikes and deleted Community posts leave nothing.** Community tables aren't in `change_log`.
- **`change_log` starts on 2026-11-28.** Earlier checkouts, publishes and cancellations aren't in it. It also holds private notes and whole profiles, so queries name the tables and fields they need and never return its rows.
- **The Overview's Schedule views count every account**, with or without a ticket. Insights counts current ticket holders.

## What the app records

### The events table

```sql
-- What members and visitors did that no other table keeps (docs/feature-analytics.md).
-- Like every table, RLS is enabled with no policies.
create table public.analytics_events (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  edition_id bigint not null references public.editions (id) on delete cascade,
  -- Null for visitors and members who opted out. Deleting an account deletes its events.
  profile_id uuid references public.profiles (id) on delete cascade,
  -- Tells a visitor from a member whose events carry no profile_id.
  signed_in boolean not null,
  name text not null check (name ~ '^[a-z][a-z_]{0,39}$'),
  -- The route's pattern, such as /members/schedule/:sessionId, never the address itself.
  route text check (char_length(route) <= 100),
  -- The session a page view, RSVP refusal or link click was about.
  session_id uuid references public.sessions (id) on delete set null,
  -- Small facts the catalogue names for this event, such as {"fields":["title"]}.
  props jsonb not null default '{}' check (pg_column_size(props) <= 2000)
);

alter table public.analytics_events enable row level security;

create index analytics_events_by_name on public.analytics_events (edition_id, name, at);
create index analytics_events_by_profile on public.analytics_events (profile_id, at) where profile_id is not null;
create index analytics_events_by_session on public.analytics_events (session_id, name) where session_id is not null;

-- Totals kept after raw events are deleted. No identities.
create table public.analytics_totals (
  edition_id bigint not null references public.editions (id) on delete cascade,
  period text not null check (period in ('day', 'week', 'edition')),
  -- The period's first day in America/Toronto; the edition's year's first day for 'edition'.
  starts_on date not null,
  name text not null,
  -- '' when the total covers every route or group.
  route text not null default '',
  dimension text not null default '',
  team boolean not null default false,
  events integer not null,
  -- Distinct people in this period. Never add these across periods.
  people integer not null,
  primary key (edition_id, period, starts_on, name, route, dimension, team)
);

alter table public.analytics_totals enable row level security;
```

`props` takes only what the catalogue lists. `app/lib/analytics.ts` holds the catalogue as a Zod schema per event, and anything else is dropped before writing, so a new kind of data needs a reviewed change. Every row is written by the database function `record_analytics_events`, which checks the switch, the member's opt-out and whether their account is deactivated in one place.

Neither table gets a `log_change` trigger: archiving events would store them twice and defeat their deletion.

### Event catalogue

Names are `thing_happened` in the past tense. **Browser** events come from the page, **server** events from actions and the two loaders that do one-off work (the sign-in callback, and the Members page's Filter, where each run may be a Claude call). `width` is small (a phone), medium or large.

| Event | From | When | Props | Answers |
|---|---|---|---|---|
| `page_viewed` | Browser | A page opens or the address's path changes | `width`; in the Members area, `view`: simple, dreamy or immersive, as shown; on public pages, `from`: search, social, email, limicon or other; on a form about a session, `form`: host, harvest or content | Q1–Q10 |
| `experience_chosen` | Browser | A view is chosen on the slider | `width`, `view` | Q10 |
| `sign_in_requested` | Server | The email or Google button is used, no identity | `method`, `ok` | Q1 |
| `sign_in_failed` | Server | The callback rejects a link, no identity | `reason`: no code or rejected | Q1 |
| `signed_in` | Server | The callback succeeds | | Q1, Q2 |
| `form_rejected` | Server | A registration, session, profile, Host Feedback, Session Participant Feedback or session content form is refused by its checks | `form`, `fields`: the field keys, never what was typed; questions admins added count together as `added` | Q1, Q3, Q8 |
| `checkout_cancelled` | Browser | Someone returns from Stripe without paying | | Q1 |
| `checkout_failed` | Server | Stripe doesn't open a checkout | `tier` id | Q1 |
| `schedule_filtered` | Browser | A view, layout or filter is chosen on the schedule | `view`, `layout`, `filters`: which kinds, and the `type` chosen | Q4, Q5 |
| `calendar_subscribe_opened` | Browser | The subscribe panel opens | | Q9 |
| `calendar_subscribe_chosen` | Browser | One of its links or Copy is chosen | `kind`: google, webcal or copy | Q9 |
| `member_search` | Server | The Members page's Filter runs | `source`: ai, words or failed; `results`; `seconds` | Q9 |
| `search_empty` | Browser | A schedule, Community or Content search finds nothing | `where` | Q4, Q6 |

RSVPs, Join links followed, posts, likes, comments, sent forms, profile saves and tickets aren't events: their tables already say so, and two records of one fact drift apart.

### Never recorded

- Search words, or any text people write. Addresses carry search words (`?q=`), which is why events hold the route's pattern.
- Whose profile, post or message someone looked at. A profile view stores the route only.
- IP addresses, user agents, exact locations, or a fingerprint of a device.
- Anything in `/admin`. Work by the team belongs to the contribution log.
- Anything on Liminal Calendar's pages, a site of its own.
- Session recordings, mouse movement or keystrokes.

### How events are written

- **Pages.** `usePageViews` (`app/components/use-analytics.ts`), called in `app/root.tsx`, posts to `/api/events` with `navigator.sendBeacon` when the path changes. Counting in loaders would overcount: the schedule reloads its data whenever the calendar changes, and every like or comment reruns the page's loaders. It would also count crawlers, which mostly don't run scripts.
- **Actions and loaders.** `services.track(name, props, about)` on `servicesContext` adds to a list held for the request. The event must be tracked before any error is thrown, such as Stripe's on checkout.
- **Writing.** After the response, the services middleware writes the list in one insert inside `waitUntil`, on the request's own connection rather than the form post's transaction. A refused or rolled-back post therefore keeps its event, and analytics adds no wait to the page. A failed write logs an error and is otherwise ignored: analytics must never break a page.
- **Closing the connection.** The middleware ends the connection in its `finally`, so the insert runs before `sql.end()` there, and before the calendar sync's own `end()` on form posts.
- **`/api/events` is kept apart from other posts.** Every signed-in post today runs in a tagged transaction and then starts a calendar sync; the middleware skips both for this path, or each page view would start a sync.
- **What `/api/events` accepts.** Only browser events in the catalogue, with a route pattern the app knows, from this site (`Sec-Fetch-Site: same-origin`), up to 2 KB. The server sets the person, the edition and the time. While statistics are off, pages send nothing: the root layout marks `<html>` when they're on. Visitors can post to it, so counts from public pages can be inflated; the Worker's rate limit (`EVENTS_LIMIT`, 600 a minute from one address) caps that, and no decision should rest on a public count alone.
- **CSP.** The beacon goes to the app itself, which `default-src 'self'` allows.
- **The address is under `/api`,** which `RESERVED_SLUGS` already keeps from pages admins add.
- **Left out:** `/members/schedule/version`, which open schedules ask for every 10 seconds, `/media/`, and requests by a deactivated account.

### Totals and deletion

A daily job (`app/lib/analytics-totals.server.ts`) rolls yesterday's events into `analytics_totals` (recounting the last three days, so a missed run repairs itself), then deletes raw events past their date. A period whose raw events have been deleted is never recounted. It runs as a second Cron Trigger in `cloudflare.config.ts`; `scheduled` in `workers/app.ts` picks the job by `controller.cron`.

It also stores each funnel's people for the edition, as `funnel_registration`, `funnel_hosting` and `funnel_attending`, because steps that need events can't be worked out once those are gone (`storeFunnelTotals` in `app/lib/insight-funnels.server.ts`). The dimension is the step and its outcome, such as `ticket:stopped`: reached, stopped, in progress or unknown. `skipped` and `comped` count the people left out. A step that isn't recorded has no row, which tells it from a step nobody reached. They're replaced each day until the edition is past its date, and an edition that reaches that date without any gets them before its events are deleted. Insights reads them from then on.

### Size and cost

About 100,000 events an edition *(estimate: 400 members × 10 visits × 15 events, plus visitors and before the event)*, or 30–50 MB with indexes. Even twice that fits the database, and the extra requests are a small part of what Workers Paid includes. Check the Supabase plan's storage limit before the event.

## Privacy

- **The Privacy Policy comes first.** CON-3 says the privacy notice tells members participation is recorded, and the current policy doesn't mention it. Events stay off until it does. The draft wording: *"We record which pages of the app members open and which features they use, to improve Limicon. We don't record what you search for, and we don't share this with anyone. We delete it 90 days after the event and keep only totals."*
- **A switch.** `editions.analytics_on`, off by default: **Record statistics** on the console's Limicon page, beside the registration and Host a Session switches. The database checks it before writing.
- **Opting out.** Settings has "Count my visits in Limicon's statistics", on by default. Off, the member's events are written without their `profile_id`. Browsers sending Global Privacy Control are treated as off.
- **No cookies or browser storage** for analytics, for members or visitors.
- **Retention.** Raw events go 90 days after the edition's last day *(proposed; PRD open question 11 sets the final periods)*. Deleting an account deletes its raw events.
- **Aggregates by default.** Insights shows counts of people, not lists. Names appear only where the team would help that person: an unfinished checkout (as the Overview does now) or a session without a meeting link. No page shows one member's browsing, and the person page in Users gains nothing from events.
- **Who sees it.** The `insights` privilege, "See insights", in `app/lib/admin-roles.ts`; Admin has it automatically. Money on the Registration page still needs `orders`, and names of people with unfinished checkouts need `orders` as they do now.

## The admin pages

Under `/admin/insights`, the **Insights** item below Emails in the console menu, shown to roles with the privilege. It opens Summary; Features, Registration, Sessions, Community and Forms are tabs beside it.

Every page has the same bar: **dates** (this edition, last 7 days, last 30 days, or chosen), **Include the team**, and **Download CSV**. Summary has no dates: it always shows the edition so far, the last 7 days and the last 12 weeks. All of them live in the address, so a view can be shared, and moving between tabs keeps them. In a funnel, the dates choose the people who started then, and show how far they've got since. Each page says when it was counted and the date recording began, so an empty chart isn't mistaken for no use.

The rules (dates, small groups, funnel arithmetic) are in `app/lib/insights.ts`, the funnels' steps and queries in `app/lib/insight-funnels.server.ts`, the Features page's in `app/lib/insight-features.server.ts`, Summary's in `app/lib/insight-summary.server.ts`, Community's in `app/lib/insight-community.server.ts`, and Forms' in `app/lib/insight-forms.server.ts`. Registration's coming back and where people come from are in `insight-returning.server.ts` and `insight-sources.server.ts`, and Needs attention's facts in `insight-attention.server.ts`. Rows of people, and anything they wrote, stay in those files: pages and downloads get counts.

How the built pages settle what the plan leaves open:

- **Who's in the registration funnel.** Anyone who has saved an answer, started checkout or got a ticket for this edition, with an account or without. Someone without one becomes the account they connect, so they count once, but the same person starting over in another browser counts again. Between paying and holding the ticket is connecting an email.
- **People who skipped a step** are left out of the whole funnel and counted under it, so every gap still adds up.
- **"Can't tell".** Whether a ticket holder came in is unknown for those who opted out of being counted, and for those whose week was over before recording began. They're neither stopped nor in progress. Browsers sending Global Privacy Control can't be told from people who never came in.
- **Hosts who accepted the guidelines** count as having opened the page, whether or not the opening was recorded. A host with a published session is in progress until it starts.
- **Summary's changes** compare the last 7 days with the 7 before, to the minute. Its charts use whole weeks from Monday, so this week's column is still growing. Active members have no comparison until recording has run for two weeks, and weeks before it began are blank rather than zero.
- **Summary counts what still stands.** A cancelled RSVP, a refunded ticket or a session taken off the calendar leaves the week it was made in, so earlier weeks can go down.
- **Weekly active members are kept** by the daily job as `active_members`, since they can't be worked out once events are deleted. After that, Summary's charts end with the edition's last week.
- **Community's posts don't say which edition they're from,** so an edition's are those since the one before it ended. What was deleted or taken back isn't counted. Private chats are never counted, not even as totals.
- **An answer** is a comment from anyone but the post's author, the team included. Unanswered posts are at least 48 hours old. The share from the five people who post most shows once 10 people have posted, since with fewer it could point at someone.
- **An Update's reach** is the ticket holders who opened the Announcements page in the 7 days after it. Posts from before recording began have none. The page can't say they read that post, and reading on the Members home isn't counted, in Community either.
- **Notifications seen** means the bell was opened. Notifications about reports are left out.
- **Kept for Community** by the daily job: `community_read_only`, and `update_opened` for each Update. The rest comes from the posts themselves or the ordinary totals.
- **Coming back goes by each person's own first week.** They count toward a later week only once that whole week is over, so a week isn't lowered by people who haven't had it yet, and weeks that begin after the edition's last day aren't followed. Members who turned off being counted aren't followed. Someone hasn't come in once they've had a ticket for 7 days, as in the registration funnel. Dates chosen are when they got their ticket.
- **Where people come from is told three ways that can't be joined:** arrivals (times, by signed-out visitors, from outside Limicon), what ticket holders say, and the tiers they bought. The `heard_about` answers are sorted by the words in them (`sortHeard`), so they're a rough guide; an answer naming two groups counts in both, groups under 5 are hidden, and no answer is shown.
- **Kept for Registration** by the daily job: `returning` and `arrivals`, with each count as a dimension.
- **Needs attention** on Summary checks the [first signs](#using-what-it-shows) each time it's opened (`needsAttention`). It names sessions, never people. Refused forms and failed links go back 14 days, so a warning goes once its cause is fixed, and harvests get 3 days after the session before too few is one. It's left out once an edition is over.
- **What's wanted is RSVPs per session,** since sessions have no limit on places. `app/lib/insight-demand.server.ts` reads the app's own tables, so this covers every session whether or not recording was on.
- **The most wanted type, day or time is named** once two of them have at least 3 sessions each, and only when it's ahead. Types nobody offers stay in the table, as gaps.
- **Who came** is out of RSVPs to sessions that have ended, had a meeting link and weren't in person, since following the Join link is what shows it.
- **Cancelled** means the member took back their own RSVP before the session began, from `change_log`, and has none now. RSVPs removed with a session taken off the calendar aren't in it.
- **Forms counts forms, not people,** since someone is asked for one for each session: hosts and co-hosts for Host Feedback and session content, members with a place for a harvest. Each is in one row, the furthest it got: sent, draft, opened, not opened. "Can't tell" is for sessions that ended before recording began and for members whose visits aren't counted. Dates chosen are when the session ended.
- **A harvest sent without being asked for,** by someone with no place in the session, is counted apart, so the share sent is of those asked.
- **Kept for Forms** by the daily job: `form_use_host`, `form_use_harvest` and `form_use_content`, with each row and how soon forms came as dimensions.
- **Feature counts under 5 are shown**, since a feature hardly anyone uses is what Q9 asks about. Groups under 5 are hidden in the breakdowns: views, and the fields that refuse a form.
- **Once events are deleted**, the pages use the kept totals, for the whole edition only. The totals don't say how many people used each kind of screen in all, or how many could have used a feature, so there are no rates then.

### Not built yet

- The Overview's two additions.
- On Forms: how many people open a form the team made.
- On Community: how many of an Update's readers went on to it from a notification, and Community searches that found nothing.
- **Compare with** another edition, and the **Worse** mark that needs it. This waits for 2028, when 2027's kept totals are the first there are to compare with.
- In a funnel: each gap's trend by week, splitting by tier, screen width or returning members, and time between steps. An opened gap shows failed links, refused fields, failed and cancelled checkouts, untouched drafts, sessions without a link and empty searches; the rest of [that table](#showing-where-people-drop-off) is still to come.
- On Sessions: the hosts' own count of who came, and how far ahead people RSVP.

### What each page is for

| Page | Shows | Answers |
|---|---|---|
| **Summary** | Weekly active members, ticket conversion, sessions published, RSVPs per member, harvest rate, each with its change; the largest drop-off in each funnel, with a link; what needs attention now | All |
| **Registration** | The registration funnel with in-progress people; time between steps; fields that refuse the form; sign-in failures; tiers; where visitors come from and how people say they heard; ticket holders who haven't come in, how soon the rest did, and whether they return | Q1, Q2 |
| **Sessions** | The hosting and attending funnels; sessions offered against RSVPs by type, day and time; cancellations and who came; sessions without a link in the next 48 hours | Q3–Q5 |
| **Community** | Readers, likers, commenters and posters each week; replies and time to first reply; Announcements reach by post; notifications read | Q6, Q7 |
| **Forms** | Owed, opened, refused and sent for both forms, by day since the session | Q8 |
| **Features** | The adoption table; use by screen width | Q9 |

The Overview keeps its totals and gains two things: **How members are doing**, a row of three Summary figures, and **Where people stop**, each funnel's largest drop-off in one sentence. Both link to Insights, and both show only to roles with the `insights` privilege.

### Showing where people drop off

Each funnel opens its page, so an admin sees where people stop before anything else. For example, with made-up numbers:

```
Registration · this edition                Compared with last edition (from 2028)
⚠ Largest drop-off: after Saved their answers. 36 of 150 people (24%) stopped here.

Saved answers    ███████████████████████       150
                   ▼ 36 stopped (24%) · 12 in progress            6 points worse  ⚠
Started checkout ███████████████               102
                   ▼ 6 stopped (6%) · 3 in progress               no change
Paid             ██████████████                 93
                   ▼ 1 stopped (1%) · 2 in progress               no change
Has a ticket     ██████████████                 90

Started to finished: 90 of 150 (60%)     Comped without checkout: 14
```

- **Drop-off sits between steps.** Each gap gives the people who stopped, as a count and a share of those who reached the step above, and the people still in progress. Continued, stopped and in progress always add up to the step above.
- **The largest drop-off is named** in a sentence at the top and marked ⚠ with words, never color alone. It's the gap with the highest share stopped, among gaps that at least 10 people reached *(proposed)*. When no gap qualifies, the page says there isn't enough data yet. A second mark, **Worse**, shows a gap at least 5 points worse than the comparison *(proposed)*.
- **Opening a gap shows why people may have stopped**, from what is recorded there:

| Gap | Shown when opened |
|---|---|
| Account → first sign-in | Links that failed, by reason; email against Google; both as counts without identities |
| Signed in → saved answers | Fields that refuse the form, most first |
| Saved answers → started checkout | Days since saving |
| Started checkout → has a ticket | Cancelled or failed checkouts; tier; the unfinished checkouts by name, for roles with `orders` |
| Has a ticket → opened the Members area | Days since buying; days until the event |
| Opened Host a session → accepted the guidelines | Screen width |
| Accepted → saved → published | Fields that refuse publishing; days drafts have sat untouched |
| Published → had a link → sent feedback | Sessions without a link, by name; form refusals |
| Opened the schedule → a session's page → followed the link | Layout, filters and screen width; searches that found nothing |
| Followed the link → sent a harvest | Days since the session; forms opened and not sent |

- **Evidence, not cause.** These are headed "What we know about this step", since a failure beside a drop-off needn't explain it.
- **Trend.** Opening a gap also charts its share stopped by week, for people whose window has closed, with the dates of noted changes marked, so a fix's effect can be seen.
- **Split by** tier, screen width or first-time against returning members, side by side for the same funnel, under the small-group rule. Screen width needs events, and applies only to steps after sign-in.
- **Steps not recorded yet** stay in place, grayed, with "Not recorded yet", and no drop-off is worked out on either side of them. The registration funnel's recorded steps therefore start at the saved answers, and end at the ticket until events are on.
- **Counts without identities**, the steps before an account, sit above the funnel under "Before an account", as totals with no drop-off figure, with accounts per 100 arrivals and a line saying it isn't a share of people.
- **Who stopped** stays a count, with the two exceptions in [Privacy](#privacy).
- **For screen readers and downloads**, the same funnel is a table with a column each for step, reached, continued, stopped, in progress and change; Download CSV gives that table.

- **Charts** elsewhere use `WeeklyChart` (`app/components/weekly-chart.tsx`), as the Overview does: plain HTML and CSS, a hover label, and "Show as a table" for screen readers. No step or group is told apart by color alone.
- **Definitions on the page.** Each figure has a short "What this counts" below it, taken from this doc.
- **Speed.** The page for a range inside the raw events reads them directly. Past editions read `analytics_totals`. Aim for under a second with 250,000 events. On a laptop running other checks, each query took about half a second or less with that many, except the Features table's at 1.3 seconds.

## Using what it shows

Numbers point at where to look; they don't say why. Each review pairs them with what members said in harvests, host feedback and email.

- **Weekly while registration is open, and twice a week during the event**, one organizer reads Summary (15 minutes) and brings the largest drop-off to the team.
- **After the event**, the team reviews Features and each funnel, and decides what to simplify, explain or remove for next year.
- **Each change made from a finding** is noted with its date, the measure it should move and the result, so the next edition learns from it. A shared list is enough to start.

First signs worth acting on *(proposed; replace with Limicon's own after one edition)*. Summary's **Needs attention** checks all of them:

| Sign | Look at |
|---|---|
| Over 20% of people who saved answers haven't paid within 7 days | Checkout errors, the discount text, a follow-up email |
| Over 10% of sign-in attempts by link fail | Expired, reused or superseded email links |
| One field, fixed by at least 10 people, sends back over a third of those whose form was refused | That field's wording, or whether it's needed |
| Over 15% of ticket holders haven't come in within a week of getting their ticket | A welcome email |
| A published session has no meeting link 48 hours before it starts | That host (NOT-3) |
| A session in the next 7 days has no RSVPs | Mentioning it in an Update, or asking its host |
| Harvest rate under 30% | Timing and length of the form, emailing it |

The PRD's success measure, 95% of members completing registration without organizer help, has its first half here. "Without help" needs the team to tag requests to team@limicon.org.

## Phases

| Phase | Work | Needs | When |
|---|---|---|---|
| 0. Agree | The [decisions](#decisions-for-the-team); the Privacy Policy wording | The team | December 2026 |
| 1. Existing data *(Summary, Features, Registration, Sessions, Community and Forms built, [with gaps](#not-built-yet))* | The `insights` privilege; the [drop-off view](#showing-where-people-drop-off) for registration from account to ticket and for hosting from accepted guidelines; Registration, Sessions, Community, Forms and Features from existing tables; definitions and CSV; Schedule views counting ticket holders | Nothing recorded | Before registration opens |
| 2. Registration events *(built)* | `analytics_events`, `services.track`, `/api/events`, the switch and opt-out; sign-in, form, checkout and page events | Phase 0 | Before registration opens, since a funnel can't be filled in afterwards |
| 3. Member events *(built)* | The attending funnel; schedule, view, calendar, search and RSVP events; Summary; weekly active members | Phase 2 | Before the calendar opens |
| 4. Totals and deletion *(built)* | `analytics_totals`, the daily job, deletion | Phase 2 | Before the event ends |
| 5. Editions side by side | Comparing with last edition; final thresholds | Two editions | 2028 |

Phase 1 stands alone and is useful if the team decides against events. If registration opens before Phase 2 is ready, Phase 2's sign-in, form and checkout events go first.

## Testing

[`strategy-testing.md`](strategy-testing.md) applies. In particular:

- **Unit:** the catalogue's schemas drop unknown events and props; route patterns from paths; funnel arithmetic (continued, stopped and in progress add up to the step above; windows; skipped steps; steps not recorded yet; small groups); choosing the largest drop-off, ties and too little data included; Toronto days across both daylight-saving changes.
- **Integration:** each funnel against seeded people who stop at each step; a restarted checkout counts once; a cancelled RSVP is told from a session taken off; the team filter; the totals job run twice gives the same totals; deletion keeps totals; the opt-out writes no `profile_id`; a refused and a rolled-back form post both keep their event.
- **Backstop:** `supabase/tests/rls-backstop.test.ts` seeds a row in both new tables.
- **End to end:** opening a page writes one `page_viewed`, and liking a post writes none; a post to `/api/events` starts no calendar sync; someone without the privilege can't open Insights.

## Docs to update as it's built

[`feature-admin-console.md`](feature-admin-console.md) (pages, privilege), [`strategy-security.md`](strategy-security.md) (the public `/api/events` route, both tables), [`feature-profiles.md`](feature-profiles.md) (the Settings choice), [`config-cloudflare.md`](config-cloudflare.md) (the second Cron Trigger and rate limit), the PRD (CON-3, the data model) and the Privacy Policy.

## Build it ourselves or use a provider

The rest of this doc describes building it ourselves. The table compares that with sending the same events to an outside provider. Provider details are PostHog's, the closest fit found: funnels, feature flags and A/B tests in one service, with documented setups for Cloudflare Workers and React Router 8. Its docs and prices were checked on 2026-11-29; nothing has been tried in the app.

| | Build it ourselves | Use a provider (PostHog) |
|---|---|---|
| **Building** | **Con:** the most work: two tables, `/api/events`, the daily job, the charts and six Insights pages | **Pro:** funnels, retention and charts come ready-made, so both tables, the daily job and most Insights pages go away. Choosing, sending and testing events remains |
| **Upkeep** | **Con:** one lead builder fixes and extends it. **Pro:** no SDK or outside service to keep up with | **Pro:** the provider maintains it. **Con:** an SDK, an account and a project key to look after, and changes outside our control |
| **New questions** | **Con:** each new chart needs code and a deploy | **Pro:** organizers build and change funnels themselves |
| **Data it can use** | **Pro:** joins events directly with tickets, RSVPs, sessions and forms, including those from before recording began | **Con:** can't see our database, so tickets, RSVPs and published sessions are sent as events too, and the two records can disagree |
| **Where people see it** | **Pro:** in the admin console, with Limicon's roles and the `insights` privilege | **Con:** a separate site with its own accounts and access to manage |
| **Privacy** | **Pro:** members' activity stays in Limicon's database | **Con:** activity goes to a third party, so the no-tracker promise and the Privacy Policy wording above change, and the provider needs a data agreement. **Pro:** hosting in the EU is available, though PostHog says it doesn't remove the need for consent |
| **Retention and deletion** | **Pro:** we set the periods, and deleting an account deletes its events in the same step | **Con:** one year on the free plan and two on pay-as-you-go, and an account's deletion must also be sent to the provider |
| **Comparing editions** | **Pro:** totals are kept permanently | **Con:** a year is tight for comparing yearly events, and the free plan's single project can't keep testing apart from the live site |
| **Feature flags and A/B tests** | **Con:** not in this plan | **Pro:** included. **Con:** at 400 members, an even two-way test reliably shows only a difference of about 14 points, such as 50% against 64% *(estimate)*, so gradual rollouts are the main gain |
| **Cost** | **Pro:** no new bill; a small part of the Supabase and Workers plans. **Con:** paid in building time | **Pro:** free to 1 million events and 1 million flag requests a month, against about 100,000 events an edition *(estimate)*. **Con:** usage pricing beyond that, on terms that can change |
| **If it fails** | **Con:** shares the app's database, so heavy queries could slow the app | **Pro:** kept apart from the app's database. **Con:** an outage there loses events unless we retry |
| **Leaving** | **Pro:** plain Postgres tables | **Con:** history must be exported. Keeping `services.track` as the only way in limits the change to one module |

**If we use a provider:** send the catalogue's events from the server through `services.track`, with an ID made by hashing the member's with a secret, so no browser script, cookie or CSP change is needed. Leave out addresses' query strings, which carry search words, and keep automatic capture and session replay off. Give the provider no database access.

**Recommendation:** Phase 1 stays in the admin console either way, since it reads only existing data. For Phase 2 on, use a provider if organizers want to explore funnels themselves and building time is short; build it ourselves if keeping members' activity inside Limicon matters more.

Sources: [PostHog pricing](https://posthog.com/pricing.md), [Workers](https://posthog.com/docs/libraries/cloudflare-workers), [React Router](https://posthog.com/docs/libraries/react-router/react-router-v7-framework-mode), [GDPR](https://posthog.com/docs/privacy/gdpr-compliance.md)

## Decisions for the team

| # | Decision | Recommendation |
|---|---|---|
| 1 | Record events tied to members at all, or keep to existing data? | Record them, with the policy updated and the opt-out: Q2, Q4 and Q9 can't be answered otherwise |
| 2 | On by default with an opt-out, or off until members opt in? | On by default, if the laws named for open question 11 allow it. Members join from countries where opt-in may be required, so get this checked |
| 3 | How long are raw events kept? | 90 days after the last day |
| 4 | Use a consented cookie to learn [what share of visitors create an account](#from-visitor-to-account-what-cant-be-measured)? | No: accept accounts per 100 arrivals as a trend. A cookie needs a consent banner and still covers only those who accept |
| 5 | Who holds See insights besides admins? | Nobody at first |
| 6 | Who reads Summary each week? | One named organizer |
| 7 | Are the windows, small-group limits and first signs right? | Use them for 2027, then revise |
| 8 | [Build it ourselves or use a provider](#build-it-ourselves-or-use-a-provider)? | Settle with decision 1, before Phase 2: it depends on whether members' activity may leave Limicon |
