# Liminal Calendar

Liminal Calendar (liminalcalendar.com) is a year-round calendar of events that runs on this app, beside Limicon. Limicon is one month a year. Liminal Calendar carries on between Limicons, so people can keep attending events while they wait for the next one.

Decided with Erik, who runs Liminal Calendar: it runs on this app at liminalcalendar.com, team@limicon.org owns it and its Google calendar, and one account works on both sites. Liminal roles have no bearing on Limicon, and Limicon roles none on Liminal, except that Limicon admins can manage both.

## Goals

- Hosts can mark a Limicon session as continuing beyond Limicon. It then appears on Liminal Calendar too, and they keep hosting it there after Limicon ends.
- People who aren't part of Limicon can join Liminal Calendar, see its events and RSVP.
- Each person has one account for both sites. Nothing links two accounts, because there is only one.
- Limicon's own schedule and calendar subscription stay the full Limicon program. Liminal Calendar shows only year-round events.
- Between Limicons, Limicon's home page points visitors to Liminal Calendar. During Limicon, Liminal Calendar points them to Limicon.

## Requirements

### Marking a session as year round

- **LIM-1** The Host a Session form, and the session editor for hosts and admins, has a checkbox labeled "This event will continue beyond Limicon". It starts unticked. Smaller text underneath reads: "Liminal Calendar offers sessions year-round. Checking this box adds your event to Liminal Calendar."
- **LIM-2** On a repeating session, the box applies to every date in the series. Ticking it lets weekly and two-weekly repeats run past Limicon's last day. Weekly and two-weekly repeats always offer a **No end date** choice for the repeat's end.
  - If the box is unticked when a host picks No end date, a pop-up says the event will be listed on Limicon's calendar only for the duration of Limicon, and asks whether to add it to the year-round Liminal Calendar too. **Yes** ticks the box. **No** sets the end back to Limicon's last day, since dates after Limicon wouldn't be listed anywhere without Liminal Calendar.
  - Unticking the box while No end date is picked also sets the end back to Limicon's last day.
  - Dates during Limicon are ordinary Limicon sessions on Limicon's schedule, like every other session.
  - Dates after Limicon's last day are on Liminal Calendar only (LIM-9).
- **LIM-2a** A series with no end date keeps going indefinitely. The app keeps its next 12 weeks of dates created, and the Worker's every-minute Cron Trigger adds each new date as the window moves on (`extendOpenSeries`). Its dates share one title and description. A new date copies the series' latest date, so a host's edit to that date carries forward to later ones. Hosts can end any repeating series from a date's edit page: **End this series** asks for a last date to keep, and deletes the dates after it that haven't started, with their RSVPs and invites. Someone who hosts only some of the dates still to come can't end it.
- **LIM-3** On Limicon's schedule cards and session pages, a year-round session shows an **Offered Year Round** label next to "Recurring session", in its own color. Like the session type colors, the label is text with a color, so it doesn't rely on color alone.
- **LIM-4** Everyone who hosts or co-hosts a published Limicon session becomes a Liminal host automatically (LIM-12), whether or not they tick the box. Accounts are shared, so a returning host who is already a Liminal member is simply promoted, and nobody has to look them up. Taking the session down or deleting it later takes nothing away.

### Liminal Calendar's site

- **LIM-5** liminalcalendar.com is served by this app, with Liminal Calendar's own name, look and menu. The app chooses which site to show from the address the visitor used. Its **About** page (`/liminal/about`) carries over the welcome text from Erik's earlier site, including the support@liminalcalendar.com address.
- **LIM-6** The calendar shows every published year-round session: Limicon sessions with the box ticked (during Limicon they're on both calendars) and events created on Liminal Calendar. It uses the schedule's List, 3 Day and Monthly layouts, search, filters, time zones and live updates.
- **LIM-7** Visitors who aren't signed in can browse the calendar as guests: titles, times, hosts, descriptions and "Online" or the city. They sign in to RSVP.
- **LIM-8** Signed-in people RSVP as on Limicon, and get a calendar invite if invites are set up. The meeting link shows only to people with a place, and to hosts.
- **LIM-8a** Dates during Limicon are for Limicon ticket holders only. Liminal Calendar lists them with "Part of Limicon: ticket holders only" and a link to Limicon's tickets page, and takes no RSVPs for them from people without a ticket. Ticket holders RSVP from either site, to one set of RSVPs.
- **LIM-9** Events reach Liminal Calendar two ways. A Limicon session with the box ticked is on both calendars: its dates during a Limicon are on Limicon's schedule too, and edits made on Liminal during the year show on both, so the schedule is up to date when the next Limicon opens. An event added on Liminal Calendar (LIM-12) is on Liminal only.

### Accounts and roles

- **LIM-10** An account made on either site is the same Limicon account. Browsers keep sign-ins separate for each web address, so once Liminal is on liminalcalendar.com, people sign in there separately, with the same Google account or email. Liminal's sign-in page says so, and that a new account it makes is a Limicon account.
- **LIM-10a** On liminalcalendar.com, "Continue with your Limicon account" signs someone in with one click when they're already signed in on Limicon in that browser. Anyone who isn't is sent back to sign in with their email or Google.
- **LIM-11** Any signed-in account that isn't deactivated is a **Liminal member**: it can view the calendar and RSVP. A Liminal account opens nothing on Limicon. The Members area still needs a Limicon ticket or role.
- **LIM-12** **Liminal hosts** add events with **Add an event**, on the calendar and on My events, and edit or delete the year-round events they host or co-host. The add form is the edit form (LIM-15) plus Repeats (every week or every two weeks, with a last date or No end date), and Publish puts the event straight on the calendar. An added event has no Limicon edition and no session type besides In-Person, so it never joins Limicon's schedule, nor do the dates a series with no end date adds later. People become Liminal hosts by hosting at Limicon (LIM-4), or when a Liminal Calendar Manager or Limicon admin promotes them.
- **LIM-13** The **Liminal Calendar Manager** role (Erik) has one permission: changing people between member and host on Liminal Calendar, with a **View members** button in Liminal's menu that only managers and Limicon admins see. It opens a chart of every account: name, when they joined and their role, with a search by name, sorting (name A to Z or Z to A, newest or oldest, role; it opens in the order last used) and a filter by role, and a role picker on each row. Each person's email shows under their name. The role gives nothing on Limicon: no Members area, no admin console. Limicon admins can do the same, and they alone give or remove the Manager role. Limicon admins can also edit or remove any Liminal event.
- **LIM-14** Deactivating an account (feature-profiles.md, admin console) covers both sites.

### Hosting on Liminal Calendar

- **LIM-15** Liminal's edit form covers what hosts change during the year: title, description, date, time, length, time zone, online or in person, meeting link or place, and co-hosts (any active account). **Also change the later dates** reaches the later dates the person editing hosts or co-hosts. Limicon's own fields (session types other than In-Person, recording, the assistant, intention, photo, added questions) aren't on it and stay as saved.
- **LIM-16** Hosts edit their year-round events on Liminal Calendar, and Limicon's Host a Session still works during Limicon. It's the same session, so either edit shows on both. Once a date on the calendar has ended, its hosts can't edit it: the event page drops Edit this event, the edit page sends them to the event page, and saving is refused. Limicon admins still can. An edit applies to one date, or with "Also change the later dates" to every later date of the series: each gets the same details, start time, length and time zone, and moves by as many days as the edited date did. A series with no end date copies its latest date forward, so the change carries into later dates, including the next Limicon's.

### Google Calendar

- **LIM-17** A third calendar owned by team@limicon.org, **Liminal Calendar**, holds every published year-round session. It's public, and only liminalcalendar.com offers a link to subscribe to it. Limicon's site offers only Limicon Schedule's. The existing sync keeps it up to date ([feature-calendaring.md](feature-calendaring.md#google-calendar)). Like Limicon Schedule, it leaves out meeting links and links each event to its page on liminalcalendar.com.
- **LIM-18** RSVP invites work the same on both sites, from the existing private invites calendar.

### Between Limicons and during them

- **LIM-19** While Limicon isn't in session (outside the current edition's first and last days, or when they aren't set), Limicon's home page shows a short note that some events run year round, with a button to liminalcalendar.com. Nothing redirects, and the Members area stays open to the latest edition's ticket holders, for Community and chats, as it is now. On hold: the team keeps using Erik's current calendar until Limicon starts, so the home page shows no note until then.
- **LIM-20** While Limicon is in session, Liminal Calendar shows a note that Limicon is happening, with a button to register on Limicon's tickets page.
- Both follow the edition's dates on the admin console's Limicon page, so no one has to switch them.

## Design

### Data

- `sessions.year_round boolean not null default false`: LIM-1's box.
- `session_series` (new): one row per series with no end date. It holds the series id, its repeat (weekly or every two weeks), and the date the app has created up to. It's the only stored repeat rule; series with an end date still store nothing beyond their sessions. A date within any edition's days joins that edition, so a series continues onto a later Limicon's schedule.
- `sessions.edition_id` becomes nullable. Events created on Liminal Calendar, and dates after Limicon's last day, have no edition. A check keeps it set unless the session is year round. Limicon's queries already filter by edition, so they leave these out.
- The rule that a published session needs a session type applies only to sessions with an edition. Limicon's form also asks for a type besides In-Person, which Liminal's events never have, so that is how the app tells a session that began on Limicon from one added on Liminal (`isLimiconSession` in `app/lib/session-form.ts`): it decides which rules an edit follows, and whether a series' later dates join a Limicon's schedule.
- `profiles.liminal_role text` holds `'host'`, `'manager'` or null (member). A manager can also host. It isn't an admin role, because holding any admin role opens Limicon's Members area (`app/lib/membership.ts`).
- Year-round sessions use the existing tables for hosts, RSVPs, series and calendar events.

### Code

- **One rule for who may do what.** `app/lib/liminal.ts` (pure, with unit tests) decides from an account's facts what it may do on Liminal (`liminalAccess`, `canRsvpTo`, `canSetRole`), as `membership.ts` does for Limicon. It also holds when Limicon is in session (`limiconInSession`), the sign-in return path and the domain rule.
- **Data.** `app/lib/liminal.server.ts` lists and loads Liminal's events, finds people, and reads and sets Liminal roles. `app/lib/liminal-actions.server.ts` saves an edit: `mergeLiminalEdit` keeps Limicon's own fields, the session form's checks run, then `updateSession`, and `applyToSeriesDates` for later dates. `createLiminalEvent` saves a new event: `newLiminalEvent` takes only the form's fields, the session form's checks run with the `liminal` option, then `createSession` with no edition.
- **Pages.** Liminal's routes sit under `/liminal` with their own layout (`app/routes/liminal/`): the calendar (`/liminal`, upcoming or past, with search), event pages (`/liminal/events/:id`, RSVPs), sign-in, My events (`/liminal/host`, editing at `/liminal/host/:id`) and View members (`/liminal/members`). The note during Limicon (LIM-20) is in the layout.
- **One-click sign-in** (LIM-10a, `app/lib/liminal-handoff.ts`). Liminal's button goes to `/liminal/handoff/start` on Liminal's address, which saves a random state in a cookie and goes to `/liminal/handoff` on Limicon's address. There, for someone signed in, a one-time code tied to that state is saved as hashes in `liminal_handoffs` and sent to `/auth/handoff` on Liminal's address, which uses it up, checks the state cookie, and signs the account in with Supabase's secret key (`signInAs`). To try it locally, see `.dev.vars.example`.
- **Sign-in.** `/liminal/sign-in` uses Limicon's sign-in and sets a `liminal_return` cookie, so `/auth/callback` sends the person back to the Liminal page they came from. An emailed link does so on any device, since it carries the page to go on to. Only the pages `liminalReturnPath` lists are allowed, so a new page people sign in from needs adding there. Limicon's own sign-in page clears it.
- **The domain.** When liminalcalendar.com, or the host `LIMINAL_URL` names, points at the Worker, `workers/app.ts` sends its home page to `/liminal` on that host, serves Liminal's pages, sign-in and pictures there, and redirects anything else to Limicon's address (`liminalHostRedirect`).
- **The address setting.** `LIMINAL_URL` is Liminal Calendar's home page, defaulting to `APP_URL` + `/liminal`. Limicon's home page note and the Liminal Google calendar's event links use it.
- **The label.** `SeriesBadge` sits beside `YearRoundBadge` (`app/components/series-badge.tsx`), in violet: `#F1EAF8` background with `#3E2A57` text, and `#33263F` with `#E4D6F3` in dark mode. Neither is a session type's color, so it won't be read as a type. Liminal's pages use the same violet.
- **Tab icon.** Liminal's pages show their own browser tab icon, a violet calendar page with a lit doorway (`design/liminal-icon.svg`, rendered to `public/favicon-liminal*`), and the rest of the app shows Limicon's knot; `tabIcons` in `app/lib/liminal.ts` picks by path. The knot is Limicon's logo, and Limicon owns Liminal Calendar, but each keeps its own mark.

### Setup outside the code

- **Domain.** A Worker's custom domain must be in the Worker's own Cloudflare account, so liminalcalendar.com moves to the Limicon account: add it there (the scan copies its DNS records), then the calendar's owner switches the registrar's nameservers to the two Cloudflare gives. Erik's current site stays up until Limicon starts. To test before then, connect only the subdomain `app.liminalcalendar.com`: add it as a custom domain on the Worker (`domains` in `cloudflare.config.ts`), set `LIMINAL_URL` to it, and add its two addresses to Supabase's allowed redirect addresses, as for sign-in below. It isn't connected yet. When Limicon starts, add `liminalcalendar.com` as a custom domain (this replaces the record pointing at the old site) and set `LIMINAL_URL` to `https://liminalcalendar.com/liminal`. The test subdomain can then go.
- **Sign-in.** Add two addresses to Supabase's allowed redirect addresses: `https://liminalcalendar.com/auth/callback`, for Google, and `https://liminalcalendar.com/auth/callback\?next=**`, for email links, which carry the page to go on to. Without the second, links emailed from Liminal's address don't work. The backslash is needed, since a bare `?` stands for any one character. Google sign-in already goes through Supabase, so Google's client needs no change. Postmark sends Liminal sign-in emails, as it does Limicon's ([config-postmark.md](config-postmark.md)). Signing in on one domain doesn't sign someone in on the other, though it's the same account.
- **One-click sign-in.** Copy Supabase's secret key (Supabase dashboard, **Project Settings → API Keys**) and save it with `npm run secret:put SUPABASE_SECRET_KEY`. The button shows only once the key is set and Liminal has its own address.
- **Google Calendar.** `npm run calendar:connect` creates the third calendar, makes it public and writes `GOOGLE_LIMINAL_CALENDAR_ID` to `cloudflare.config.ts`.

## Build order

Each step goes live on its own.

1. LIM-1 to LIM-4: the checkbox, `year_round`, the label, and host status. Limicon's site only. Built.
2. LIM-2 and LIM-2a: repeats past Limicon's last day, No end date, and End this series. Built.
3. LIM-17 and LIM-18: the third Google calendar. Built; it starts once `npm run calendar:connect` has run again and its id is deployed.
4. LIM-19: the home page note between Limicons. On hold until Limicon starts; nothing on the home page yet. To add it, `app/routes/public/home.tsx` shows the note when `limiconInSession` (`app/lib/liminal.ts`) is false, linking to `settings.liminalUrl`.
5. LIM-5 to LIM-11 and LIM-20: Liminal's site, with sign-in, guest browsing, the calendar, event pages, RSVPs and the note during Limicon. Built, at `/liminal`; on liminalcalendar.com once the domain points here.
6. LIM-12 to LIM-16: adding and editing events on Liminal, the Manager role and View members. Built.

Not built yet, from the requirements above:

- LIM-6: the calendar is a list by day with search, without the schedule's 3 Day and Monthly layouts, filters or live updates.
- LIM-15: the add and edit forms have no photo upload.

The calendar's current users and events aren't moved over. They start fresh: people make accounts here, and hosts re-create their events with Host a Session when Limicon opens.

## Open questions

- **Look and emails.** The site stays plain until the team's design sessions settle fonts and colors, which Liminal then shares with Limicon. Guests browse as on Erik's earlier site and sign up to join (LIM-7). Emails come from Limicon's sender until decided otherwise.
