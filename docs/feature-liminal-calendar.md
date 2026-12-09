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
- **LIM-2a** A series with no end date keeps going indefinitely. The app keeps its next 12 weeks of dates created, and the Worker's every-minute Cron Trigger adds each new date as the window moves on (`extendOpenSeries`). Its dates share one title and description. A new date copies the series' latest date, so a host's edit to that date carries forward to later ones. Hosts can end any repeating series from a date's edit page: **End this series** asks for a last date to keep, and deletes the dates after it that haven't started, with their RSVPs and invites.
- **LIM-3** On Limicon's schedule cards and session pages, a year-round session shows an **Offered Year Round** label next to "Recurring session", in its own color. Like the session type colors, the label is text with a color, so it doesn't rely on color alone.
- **LIM-4** Everyone who hosts or co-hosts a published Limicon session becomes a Liminal host automatically (LIM-12), whether or not they tick the box. Accounts are shared, so a returning host who is already a Liminal member is simply promoted, and nobody has to look them up. Taking the session down or deleting it later takes nothing away.

### Liminal Calendar's site

- **LIM-5** liminalcalendar.com is served by this app, with Liminal Calendar's own name, look and menu. The app chooses which site to show from the address the visitor used.
- **LIM-6** The calendar shows every published year-round session: Limicon sessions with the box ticked (during Limicon they're on both calendars) and events created on Liminal Calendar. It uses the schedule's List, 3 Day and Monthly layouts, search, filters, time zones and live updates.
- **LIM-7** Visitors who aren't signed in can browse the calendar as guests: titles, times, hosts, descriptions and "Online" or the city. They sign in to RSVP.
- **LIM-8** Signed-in people RSVP as on Limicon, and get a calendar invite if invites are set up. The meeting link shows only to people with a place, and to hosts.
- **LIM-8a** Dates during Limicon are for Limicon ticket holders only. Liminal Calendar lists them with "Part of Limicon: ticket holders only" and a link to Limicon's tickets page, and takes no RSVPs for them from people without a ticket. Ticket holders RSVP from either site, to one set of RSVPs and one capacity.
- **LIM-9** Liminal Calendar events don't appear on Limicon's schedule or Limicon's calendar subscription. Only Limicon sessions do, including those with the box ticked.

### Accounts and roles

- **LIM-10** An account made on either site is the same account. Each site has its own sign-in page, and since browsers keep sign-ins separate per site, people sign in on each site separately, with the same Google account or email.
- **LIM-11** Any signed-in account that isn't deactivated is a **Liminal member**: it can view the calendar and RSVP. A Liminal account opens nothing on Limicon. The Members area still needs a Limicon ticket or role.
- **LIM-12** **Liminal hosts** can create events on Liminal Calendar and edit, take off the calendar, or delete the events they host or co-host. People become Liminal hosts by hosting at Limicon (LIM-4), or when a Liminal Calendar Manager or Limicon admin promotes them.
- **LIM-13** The **Liminal Calendar Manager** role (Erik) has one permission: changing people between member and host on Liminal Calendar, from a Manage hosts page on liminalcalendar.com. It gives nothing on Limicon: no Members area, no admin console. Limicon admins can do the same from that page, and they alone give or remove the Manager role, from a user's page in Limicon's admin console. Limicon admins can also edit or remove any Liminal event.
- **LIM-14** Deactivating an account (feature-profiles.md, admin console) covers both sites.

### Hosting on Liminal Calendar

- **LIM-15** Liminal hosts create and edit events with the session editor, minus fields only Limicon uses: theme, the AI options and recording privacy. Repeats, co-hosts, photos, online or in person, and meeting links work as on Limicon. Co-hosts can be any Liminal member.
- **LIM-16** Hosts of a Limicon session with the box ticked edit it on Limicon until Limicon ends, and on Liminal Calendar after that. Each date is edited on its own (feature-sessions.md → Repeating sessions), so after Limicon, the series' later dates are edited on Liminal Calendar. A host can add more dates to a series there.

### Google Calendar

- **LIM-17** A third calendar owned by team@limicon.org, **Liminal Calendar**, holds every published year-round session. It's public, and only liminalcalendar.com offers a link to subscribe to it. Limicon's site offers only Limicon Schedule's. The existing sync keeps it up to date ([feature-calendaring.md](feature-calendaring.md#google-calendar)). Like Limicon Schedule, it leaves out meeting links and links each event to its page on liminalcalendar.com.
- **LIM-18** RSVP invites work the same on both sites, from the existing private invites calendar.

### Between Limicons and during them

- **LIM-19** While Limicon isn't in session (outside the current edition's first and last days, or when they aren't set), Limicon's home page shows a short note that some events run year round, with a button to liminalcalendar.com. Nothing redirects, and the Members area stays open to the latest edition's ticket holders, for Community and chats, as it is now.
- **LIM-20** While Limicon is in session, Liminal Calendar shows a note that Limicon is happening, with a button to register on Limicon's tickets page.
- Both follow the edition's dates in the admin console's Settings, so no one has to switch them.

## Design

### Data

- `sessions.year_round boolean not null default false`: LIM-1's box.
- `session_series` (new): one row per series with no end date. It holds the series id, its repeat (weekly or every two weeks), and the date the app has created up to. It's the only stored repeat rule; series with an end date still store nothing beyond their sessions. A date within any edition's days joins that edition, so a series continues onto a later Limicon's schedule.
- `sessions.edition_id` becomes nullable. Events created on Liminal Calendar, and dates after Limicon's last day, have no edition. A check keeps it set unless the session is year round. Limicon's queries already filter by edition, so they leave these out.
- The rule that a published session needs a theme applies only to sessions with an edition.
- `profiles.liminal_role text` holds `'host'`, `'manager'` or null (member). A manager can also host. It isn't an admin role, because holding any admin role opens Limicon's Members area (`app/lib/membership.ts`).
- Year-round sessions use the existing tables for hosts, RSVPs, series and calendar events.

### Code

- **One rule for who may do what.** `app/lib/liminal.ts` (pure, with unit tests) decides from an account's facts what it may do on Liminal (`liminalAccess`, `canRsvpTo`, `canSetRole`), as `membership.ts` does for Limicon. It also holds when Limicon is in session (`limiconInSession`), the sign-in return path and the domain rule.
- **Data.** `app/lib/liminal.server.ts` lists and loads Liminal's events, finds people, and reads and sets Liminal roles. `app/lib/liminal-actions.server.ts` saves the event form through the session form's own checks (`checkSessionForm` with `liminal: true`) and `createSession`/`updateSession` with no edition.
- **Pages.** Liminal's routes sit under `/liminal` with their own layout (`app/routes/liminal/`): the calendar (`/liminal`, upcoming or past, with search), event pages (`/liminal/events/:id`, RSVPs), sign-in, My events (`/liminal/host`, adding and editing at `/liminal/host/new` and `/liminal/host/:id`) and Manage hosts (`/liminal/hosts`). The note during Limicon (LIM-20) is in the layout.
- **Sign-in.** `/liminal/sign-in` uses Limicon's sign-in and sets a `liminal_return` cookie, so `/auth/callback` sends the person back to the Liminal page they came from. Limicon's own sign-in page clears it.
- **The domain.** When liminalcalendar.com points at the Worker, `workers/app.ts` sends its home page to `/liminal` on that domain, serves Liminal's pages, sign-in and pictures there, and redirects anything else to Limicon's address (`liminalHostRedirect`).
- **The address setting.** `LIMINAL_URL` is Liminal Calendar's home page, defaulting to `APP_URL` + `/liminal`. Limicon's home page note and the Liminal Google calendar's event links use it.
- **The label.** `SeriesBadge` sits beside `YearRoundBadge` (`app/components/series-badge.tsx`), in violet: `#F1EAF8` background with `#3E2A57` text, and `#33263F` with `#E4D6F3` in dark mode. Neither is a session type's color, so it won't be read as a type. Liminal's pages use the same violet.

### Setup outside the code

- **Domain.** liminalcalendar.com is added to Cloudflare and routed to the Worker as a custom domain. The calendar's owner either moves the domain to the team's Cloudflare account or points its DNS at it. Then set `LIMINAL_URL` to `https://liminalcalendar.com/liminal`.
- **Sign-in.** `https://liminalcalendar.com/auth/callback` is added to Supabase's allowed redirect addresses. Google sign-in already goes through Supabase, so Google's client needs no change. Postmark sends Liminal sign-in emails, as it does Limicon's ([config-postmark.md](config-postmark.md)). Signing in on one domain doesn't sign someone in on the other, though it's the same account.
- **Google Calendar.** `npm run calendar:connect` creates the third calendar, makes it public and writes `GOOGLE_LIMINAL_CALENDAR_ID` to `wrangler.jsonc`.

## Build order

Each step goes live on its own.

1. LIM-1 to LIM-4: the checkbox, `year_round`, the label, and host status. Limicon's site only. Built.
2. LIM-2 and LIM-2a: repeats past Limicon's last day, No end date, and End this series. Built.
3. LIM-17 and LIM-18: the third Google calendar. Built; it starts once `npm run calendar:connect` has run again and its id is deployed.
4. LIM-19: the home page note between Limicons. Built: `LiminalNote` in `app/routes/public/home.tsx`.
5. LIM-5 to LIM-11 and LIM-20: Liminal's site, with sign-in, guest browsing, the calendar, event pages, RSVPs and the note during Limicon. Built, at `/liminal`; on liminalcalendar.com once the domain points here.
6. LIM-12 to LIM-16: Liminal hosting, the Manager role and Manage hosts. Built.

Not built yet, from the requirements above:

- LIM-6: the calendar is a list by day with search, without the schedule's 3 Day and Monthly layouts, filters or live updates.
- LIM-13: Limicon admins give the Manager role from Manage hosts, not from a user's page in the admin console.
- LIM-15: the event form has a plain-text description and no photo upload, and doesn't set a capacity or waitlist.

The calendar's current users and events aren't moved over. They start fresh: people make accounts here, and hosts re-create their events with Host a Session when Limicon opens.

## Open questions

- **Guest view, look and emails** are Erik's to decide. Until he does: guests see the calendar as in LIM-7, the site uses the name "Liminal Commons Calendar" from his current site with Limicon's layout, and its emails come from Limicon's sender.
