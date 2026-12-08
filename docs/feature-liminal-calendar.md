# Liminal Calendar

Liminal Calendar (liminalcalendar.com) is a year-round calendar of events that runs on this app, beside Limicon. Limicon is one month a year. Liminal Calendar carries on between Limicons, so people can keep attending events while they wait for the next one.

Status: step 1 of the [build order](#build-order) is built: the checkbox (in the When section, reworded from Admin → Forms), `year_round`, the label and `liminal_role`. The rest is planned. Decided with the calendar's owner: it runs on this app, team@limicon.org owns it and its Google calendar, and one account works on both sites.

## Goals

- Hosts can mark a Limicon session as continuing beyond Limicon. It then appears on Liminal Calendar too, and they keep hosting it there after Limicon ends.
- People who aren't part of Limicon can join Liminal Calendar, see its events and RSVP.
- Each person has one account for both sites. Nothing links two accounts, because there is only one.
- Limicon's own schedule and calendar subscription stay the full Limicon program. Liminal Calendar shows only year-round events.
- Between Limicons, Limicon's site sends visitors to Liminal Calendar.

## Requirements

### Marking a session as year round

- **LIM-1** The Host a Session form, and the session editor for hosts and admins, has a checkbox labeled "This event will continue beyond Limicon". It starts unticked. Smaller text underneath reads: "Liminal Calendar offers sessions year-round. Checking this box adds your event to Liminal Calendar."
- **LIM-2** On a repeating session, the box applies to every date in the series. Ticking it lets weekly and two-weekly repeats run past Limicon's last day. Weekly and two-weekly repeats always offer a **No end date** choice for the repeat's end.
  - If the box is unticked when a host picks No end date, a pop-up says the event will be listed on Limicon's calendar only for the duration of Limicon, and asks whether to add it to the year-round Liminal Calendar too. **Yes** ticks the box. **No** sets the end back to Limicon's last day, since dates after Limicon wouldn't be listed anywhere without Liminal Calendar.
  - Unticking the box while No end date is picked also sets the end back to Limicon's last day.
  - Dates during Limicon are ordinary Limicon sessions on Limicon's schedule, like every other session.
  - Dates after Limicon's last day are on Liminal Calendar only (LIM-9).
- **LIM-2a** A series with no end date keeps going indefinitely. The app keeps its next 12 weeks of dates created, and a daily job adds each new date as the window moves on. A new date copies the series' latest date, so a host's edit to that date carries forward to later ones. Hosts can end the series from any date's editor: **End this series** asks for a last date, and removes the dates after it, along with their RSVPs and invites.
- **LIM-3** On Limicon's schedule cards and session pages, a year-round session shows an **Offered Year Round** label next to "Recurring session", in its own color. Like the session type colors, the label is text with a color, so it doesn't rely on color alone.
- **LIM-4** Ticking the box makes the session's host and co-hosts Liminal hosts (LIM-12). Unticking it later doesn't take host status away.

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
- **LIM-12** **Liminal hosts** can create events on Liminal Calendar and edit, take off the calendar, or delete the events they host or co-host. People become Liminal hosts by ticking LIM-1's box, or when a Liminal admin promotes them.
- **LIM-13** **Liminal admins** can promote members to host and demote them, make other Liminal admins, and edit or remove any Liminal event. Being a Liminal admin gives nothing on Limicon. Limicon admins can manage Liminal roles from Limicon's admin console.
- **LIM-14** Deactivating an account (feature-profiles.md, admin console) covers both sites.

### Hosting on Liminal Calendar

- **LIM-15** Liminal hosts create and edit events with the session editor, minus fields only Limicon uses: theme, the AI options and recording privacy. Repeats, co-hosts, photos, online or in person, and meeting links work as on Limicon. Co-hosts can be any Liminal member.
- **LIM-16** Hosts of a Limicon session with the box ticked edit it on Limicon until Limicon ends, and on Liminal Calendar after that. Each date is edited on its own (feature-sessions.md → Repeating sessions), so after Limicon, the series' later dates are edited on Liminal Calendar. A host can add more dates to a series there.

### Google Calendar

- **LIM-17** A third calendar owned by team@limicon.org, **Liminal Calendar**, holds every published year-round session. It's public, and only liminalcalendar.com offers a link to subscribe to it. Limicon's site offers only Limicon Schedule's. The existing sync keeps it up to date ([feature-calendaring.md](feature-calendaring.md#google-calendar)). Like Limicon Schedule, it leaves out meeting links and links each event to its page on liminalcalendar.com.
- **LIM-18** RSVP invites work the same on both sites, from the existing private invites calendar.

### Between Limicons

- **LIM-19** A switch in Limicon's console Settings, "Send visitors to Liminal Calendar", redirects Limicon's public home page and the Members area to liminalcalendar.com. Sign-in, the admin console, policies, privacy, the Code of Conduct and ticket registration stay reachable, so admins can work and people can register when the next Limicon opens.

## Design

### Data

- `sessions.year_round boolean not null default false`: LIM-1's box.
- `session_series` (new): one row per series with no end date. It holds the series id, its repeat (weekly or every two weeks), and the date the app has created up to. It's the only stored repeat rule; series with an end date still store nothing beyond their sessions. The daily job for LIM-2a runs from the Worker's existing Cron Trigger.
- `sessions.edition_id` becomes nullable. Events created on Liminal Calendar, and dates after Limicon's last day, have no edition. A check keeps it set unless the session is year round. Limicon's queries already filter by edition, so they leave these out.
- The rule that a published session needs a theme applies only to sessions with an edition.
- `profiles.liminal_role text` holds `'host'`, `'admin'` or null (member). It isn't an admin role, because holding any admin role opens Limicon's Members area (`app/lib/membership.ts`).
- Year-round sessions use the existing tables for hosts, RSVPs, series and calendar events.

### Code

- **One rule for who may do what on Liminal.** A pure module (`app/lib/liminal.ts`, with unit tests) decides, from an account's facts, whether it can view, RSVP, host or administer, as `membership.ts` does for Limicon.
- **Which site.** Middleware reads the request's host and sets a site context (`limicon` or `liminal`). Liminal's routes go under their own layout and refuse requests on Limicon's address, and the other way round. The site context also chooses sign-in emails' links, invites' event links, and Google sign-in's return address.
- **Shared parts.** The schedule components, session editor, RSVP code and photo upload already exist. They take the site context, rather than being copied.
- **The label.** `SeriesBadge` sits beside a new `YearRoundBadge` (`app/components/`), in violet: `#F1EAF8` background with `#3E2A57` text, and `#33263F` with `#E4D6F3` in dark mode. Neither is a session type's color, so it won't be read as a type.

### Setup outside the code

- **Domain.** liminalcalendar.com is added to Cloudflare and routed to the Worker as a custom domain. The calendar's owner either moves the domain to the team's Cloudflare account or points its DNS at it.
- **Sign-in.** liminalcalendar.com is added to Supabase's allowed redirect addresses. Google sign-in already goes through Supabase, so Google's client needs no change. Postmark sends Liminal sign-in emails once it's set up ([config-postmark.md](config-postmark.md)).
- **Google Calendar.** `npm run calendar:connect` creates the third calendar, makes it public and writes `GOOGLE_LIMINAL_CALENDAR_ID` to `wrangler.jsonc`.

## Build order

Each step goes live on its own.

1. LIM-1 to LIM-4: the checkbox, `year_round`, the label, and host status saved for later. Limicon's site only.
2. LIM-2 and LIM-2a: repeats past Limicon's last day, No end date, and End this series.
3. LIM-5 to LIM-11: Liminal's site on its domain, with sign-in, guest browsing, the calendar, session pages and RSVPs.
4. LIM-12 to LIM-16: Liminal hosting and roles, and the console page for managing them.
5. LIM-17 and LIM-18: the third Google calendar.
6. LIM-19: the redirect switch.

The calendar's current users and events aren't moved over. They start fresh: people make accounts here, and hosts re-create their events with Host a Session when Limicon opens.

## Open questions

- **Guest view.** LIM-7 shows guests the calendar. His current site has "Enter as Guest". Should guests see descriptions and hosts, or only titles and times?
- **Liminal's look.** Name, logo, colors and menu, from his current site or new.
- **Where Liminal's emails come from.** Limicon's sender, or a Liminal address, which needs its own Postmark setup.
- **What redirects.** LIM-19 redirects the home page and the Members area. Should past ticket holders still reach the Members area, for Community and chats, between Limicons?
