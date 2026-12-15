# Sessions

How sessions sit in time: times and time zones, the session lifecycle, repeating sessions, and RSVPs. [`feature-calendaring.md`](feature-calendaring.md) covers getting sessions onto members' own calendars. The session form's fields and what hosts and admins may do are in the PRD: [Session form fields](Limicon%20Platform%20PRD.md#session-form-fields) and requirements SES-1 to SES-10 and CAL-1 to CAL-10.

Status: draft, 2026-11-30. Built: hosting (host guidelines, the session editor with drafts, publishing and co-hosts, each host's list of sessions, in `app/routes/members/host*.tsx`), and the schedule's list, 3 Day and Monthly views with session pages, RSVPs, the waitlist and My Schedule (`app/routes/members/schedule*.tsx`). Also repeating sessions, session photos, hosts' drafts and RSVP tools on Hosting, and the Host Feedback and Harvest forms. Not yet: Duplicate.

## Times and time zones

- A session stores `starts_at` and `ends_at` as `timestamptz`, and `time_zone` as an IANA zone name such as `America/Toronto`.
- The host enters a date, a start time and a length in minutes, in the session's zone, which defaults to the host's browser time zone. The server converts the start to an instant and adds the length for the end, so a session can run past midnight. `app/lib/zoned-time.ts` does the conversion with `Intl`.
- Viewers see times in their own zone, or the one they pick (CAL-3). Display uses only the instants.
- The stored zone records what the host meant. The editor uses it to show hosts their own clock times, and Duplicate uses it to keep the same clock time across a daylight-saving change.
- Convert with a time-zone-aware library, or `Temporal` where the runtime has it. Adding hours to a `Date` gets daylight saving wrong.
- A clock time that doesn't exist in the session's zone (skipped when clocks go forward) fails validation with a message. A time that happens twice (when clocks go back) takes the earlier one.

### Daylight saving during the event

Limicon runs for about four weeks around the March equinox, when much of the world changes its clocks. In 2027:

- 14 March: the US and Canada move to daylight time.
- 28 March: the UK and EU move to summer time.
- 4 April: New Zealand and south-eastern Australia leave daylight time.

Between 14 and 28 March, Toronto is 4 hours behind London instead of 5. A weekly 12:00 Toronto session is at 17:00 London on 10 March and at 16:00 on 17 March. Tests use dates on both sides of each change.

## Opening the Host a Session form

"Turn Host a Session form on" in the console's Settings switches (CAL-9, `editions.host_form_open`) decides whether members can start a new session. The schedule is always visible. While it's off, Host a session in the menu, the home page box, the Hosting view's button and the Host a session page are grayed out in place (`HostClosed` in `app/components/host-closed.tsx`), so members know hosting is coming, and `/members/host/new` sends them back to `/members/host`, which says the form isn't open yet. Admins can always host. Hosts can still edit and publish sessions they already have. `Membership.canHost` carries the rule.

The form also closes by itself once Limicon ends, so nobody has to switch it off: when the end time in the console's Settings event section passes (`editions.ends_at`, `Membership.ended`), members can't start a session even with the switch on. Their Schedule closes too: it's grayed out in the menu and on the home page, which leads instead with "For year-round events, visit Liminal Calendar" and a link there. The Host a session page says Limicon has ended and points to Liminal Calendar. Community, Content, chats and the rest stay open. Admins keep both Schedule and hosting.

## Lifecycle

A session is either unpublished or published. "Save draft" in the editor saves it unpublished, and "Take off the calendar" turns a published session back into a draft, keeping every field. It first opens a warning ([Taking a session off the calendar](#taking-a-session-off-the-calendar)). Once saved, "Save draft" (or "Save changes", for a published session) grays out as "Draft saved" (or "Saved") until the host changes something, and again if they undo it, so they can see it's saved. The editor compares the form's answers with how they were when it opened (`useChanged` in `app/components/session-editor.tsx`).

| Status | Calendar page | Members' own calendars |
|---|---|---|
| Unpublished | Its hosts and admins only | Never; leaving published removes it from feeds and sends cancellations to invite holders |
| Published | Everyone the role allows | Yes |

- **Cancelling** a session means [taking it off the calendar](#taking-a-session-off-the-calendar).
- **When a host's account is deactivated,** their sessions that haven't ended come off the calendar as drafts, without their RSVPs and waitlist, and can't be published while the account is deactivated. They also stop co-hosting sessions that haven't ended, which stay on the calendar ([`feature-admin-console.md`](feature-admin-console.md#access)).
- **Deleting** removes a session with its RSVPs and forms. **Delete** is a red button beside the editor's other buttons, for drafts and published sessions, and asks first. Hosts are told they won't be able to undo it, and the pop-up doesn't mention the Archive, so hosts keep drafts themselves rather than asking the team. A published session's pop-up also says who loses their place and who Google emails (`deleteNotice`), and sends hosts who want a draft to Take off the calendar. The calendar sync still cancels its invites, since `calendar_events` has no foreign key. Admins can restore a deleted session from the Archive.
- **Past sessions** are the ones whose `ends_at` has passed. No status marks them, so nothing has to update sessions as time passes.

### Taking a session off the calendar

- **The warning.** In the editor, hosts' and admins' alike, a pop-up (`TakeOffDialog` in `app/components/session-editor.tsx`) says the session will be saved as a draft. Keep it on the calendar, or Escape, changes nothing. The admin console's Sessions list asks with the browser's own confirmation. Both use `takeOffNotice` (`app/lib/take-off.ts`) to say who loses their place and who may be emailed. It counts members with a place and the waitlist separately, and for a session that has ended it says the RSVPs are kept.
- **RSVPs.** If the session hasn't ended, confirming removes its RSVPs and waitlist (`uninviteOnTakeOff` in `app/lib/sessions.server.ts`), so people RSVP again if it's re-published. Ended sessions keep theirs. Hosts and co-hosts stay on the session, so publishing it again sends them new invites.
- **Who is told.** The only notice is Google's email when the calendar sync cancels an invite, so it needs the [Google Calendar sync](feature-calendaring.md#google-calendar) to be set up; locally it's off. Registered members, hosts and co-hosts can have invites. Waitlisted members don't, so nothing tells them. Taking an ended session off cancels its invites too. The app's own cancellation email (NOT-1) isn't built.

## Repeating sessions

A new session's form asks whether it repeats: no, weekly, every two weeks, or on other dates the host lists, each with its own start time. Weekly and two-weekly repeats run until a date the host picks, which defaults to the event's last day. Saving creates one full session per date in one transaction (`createSession`), all sharing a `sessions.series_id`. No recurrence rules are stored.

- **Clock time.** Each date keeps the first one's clock time in the session's zone, so a weekly noon session stays at noon across a daylight-saving change (`checkRepeats` in `app/lib/session-form.ts`). Adding days to the first start would shift later dates by an hour.
- **Titles and descriptions.** "All sessions have the same title and description" starts checked, and every date takes the first one's. Unchecked, the form shows a title and description box for each further date, such as for a series in parts; an empty box takes the first session's. `repeatRows` in `app/lib/session-form.ts` lists the dates in the same order for the form and the server, which reads the boxes against it.
- **Each date is a full session,** with its own RSVPs, capacity, waitlist, meeting link, status and calendar event. Hosts edit, unpublish or delete each date on its own; the edit page lists the series' other dates, and the session page shows members the published ones under "Also on". Schedule cards and session pages mark each published date that has another on the calendar "Recurring session" (`SeriesBadge`). They don't number the parts, so members don't read a later date as needing the earlier ones. Sessions that continue beyond Limicon also show "Offered Year Round" in violet (`YearRoundBadge`, [`feature-liminal-calendar.md`](feature-liminal-calendar.md)).
- **Nothing works across the series,** such as RSVPing to every date or editing "this and later sessions". Each date is an ordinary session to everything else, including RSVPs, reminders, feeds, invites, harvest forms and content, so calendar events need no `RRULE` or time-zone blocks.
- **Limits.** Up to 30 extra dates, all within the event, unless the session continues beyond Limicon: then dates may run past the last day, and weekly or two-weekly repeats can have **No end date**, with **End this series** on each date's edit page ([`feature-liminal-calendar.md`](feature-liminal-calendar.md)).
- **Duplicate (not built).** A Duplicate action on any session the host can edit would open the editor filled in from the original, co-hosts included, with the date left empty.

## Co-hosts

Hosts add co-hosts in the editor (SES-5) by typing @ and a name, then choosing the person, as an email app picks recipients; a comma, Enter or Tab takes the highlighted match. Only tags are posted, so typed text never becomes a co-host. The search (`/members/host/people`, `findMembers`) finds members who can co-host: current-edition ticket holders and admins, not deactivated, by name or a whole email address, with a masked email to tell apart people of the same name. On save the server checks every id again (`ineligibleCoHosts`). Co-hosts can edit the session like its host; the host who created it can't be removed.

## Schedule

Members > Schedule (`app/routes/members/schedule*.tsx`) shows the edition's published sessions. The queries are in `app/lib/schedule.server.ts`.

- **Layouts (CAL-1).** Tabs switch between List, 3 Day and Monthly, kept in the URL as `?layout=list`, `?layout=3day` or `?layout=month` with the shown days in `?date=`, so links and the back button keep them. Each layout works with every schedule (Limicon, My Schedule, Hosting), the search and filters, the viewer's zone and live updates.
  - **Remembered.** The layout a member last opened is saved in `profiles.schedule_layout` (`app/lib/schedule-layout.server.ts`), and an address without `?layout=` opens on it, on any device. Members who haven't picked one see List. The admin Overview's "Schedule views" counts how many members have each layout as their default.
  - **Switching clears filters.** Switching layout, or between Limicon Schedule, My Schedule and Hosting, drops the search and filters and keeps only the schedule, layout and date.
  - **List.** Sessions grouped by the viewer's calendar day, upcoming soonest first, with past sessions behind a filter.
  - **3 Day.** Three days side by side, each session placed by its times in the viewer's zone, with overlapping sessions sharing the column: up to three side by side, two on phones, and the rest behind a "+N more" pop-up. Previous and Next move three days.
  - **Monthly.** A Sunday-first grid, with each date's first sessions on wider screens and a count on phones. Hovering a date, focusing it, or tapping or pressing Enter on it opens a pop-up listing that date's sessions with links; Escape, the X or tapping outside closes it. On wider screens the pop-up opens below the date, or above it when the window has more room there, so dates near the bottom of the window don't need scrolling. Previous and Next move a month.
  - Both calendar layouts show every session starting in their days, finished or not, so they have no When filter. Without a `date` they open on today, or on the event's first day while the event is ahead. Day arithmetic and the 3 Day lanes are in `app/lib/calendar.ts`; the views in `app/components/schedule-calendar.tsx`.
- **Session type colors (CAL-11).** `app/lib/type-colors.ts` gives each session type a color, used only as a stripe and a dot beside the type's name, never as text color. A session with several types takes its first type's color for its stripe, and shows a dot by each type. A compact legend under the filters lists all eight.
- **About this session.** Hosts format the description in a basic rich text editor (bold, italics, underline, strikethrough, lists, quotes, links, emoji; no headings or uploads). `sessions.description_doc` holds the cleaned document (`app/lib/rich-text.ts`) that session pages draw; `sessions.description` keeps its plain text for search.
- **Cards.** A click anywhere on a session's card opens its page. The card shows the first two lines of About this session, and Read more opens the full formatted text in place; the RSVP and Edit controls, Read more and the opened text keep their own clicks.
- **Photos.** Each session shows a square picture: on the left of its list card, and at the top of its page beside the title and hosts. It's the session's own photo (`sessions.image_key`, optional in the editor), else the profile picture of the host who created it (`profiles.avatar_key`, set on Edit profile), else Limicon's logo (`public/logo-square.png`); `sessionPhoto` in `app/lib/photos.ts` chooses, with alt text for each. Before uploading, the photo cropper (`app/components/photo-cropper.tsx`, geometry in `app/lib/photo-crop.ts`) shows the photo behind a dotted square, or a dotted circle for profile pictures, where members zoom, drag or use the arrow keys to place it, or tick Fit the whole photo to show all of it on Limicon's teal. The browser then draws an 800 × 800 JPEG, so any photo it can open works, whatever its size or shape. That JPEG goes to `/upload/photo` (`app/routes/upload-photo.ts`): members and admins only, PNG, JPEG, GIF or WebP up to 5 MB, and the file's first bytes must match its type. The file goes into the R2 media bucket at once, and only the form's Save puts its key on the session or profile; Save waits while an upload is unfinished, and the database refuses keys that aren't stored images.
- **Three schedules.** Limicon Schedule (every session), My Schedule (`?view=mine`, below) and Hosting (`?view=hosting`: published sessions the member hosts or co-hosts, each with Email RSVPs, View RSVPs and, until it ends, Edit; with "View Host Guidelines", which opens a new tab, and "+ Host a Session" at the top right). Above them, Hosting shows a **Drafts** section when the member has unpublished sessions, each with Edit and **Publish to Calendar**. Publishing there runs the editor's publish checks on the saved draft (`publishDraft` in `app/lib/session-actions.server.ts`); a draft that's missing something stays a draft, and its card lists what to add. Drafts are also listed under Host a session.
- **Search and filters (CAL-2).** The search matches titles, descriptions and host names, ignoring case. Session type filters too. All of them live in the URL, so a filtered view can be shared. They sit in a "Search and filters" box that starts closed, so the schedule fills the page; it stays open, with a count, while any are applied.
- **The viewer's time zone (CAL-3).** The zone a member picks under Time zone in Settings, saved as `profiles.time_zone`; on Automatic, the default, which saves null, their browser's, which the schedule reads and keeps in a `tz` cookie; otherwise Toronto's. The schedule names the zone it's using, without a control to change it. `app/lib/format-time.ts` names the zone and locale in every format, so the server and the browser render the same text and hydration matches. It writes "GMT" where some browsers say "GMT+0" (`plainGmt`), and reuses its formatters, since making one for each session slows long schedules. Havana can still differ: the server and Chrome have different rules for its winter time. A session's page also shows the host's own time when the zones differ.
- **Live updates (CAL-4).** While the tab is visible, an open schedule or session page fetches `/members/schedule/version` every 10 seconds: a marker built from the count of published sessions, the latest `updated_at` and the total count. When it changes, the page reloads its data. Browsers can't subscribe to Supabase Realtime because the tables have no RLS policies, and Hyperdrive's read caching is off, so each check sees the current database.
- **Session pages (CAL-10)** give the Join link only to members with a place and the session's hosts ([Attendance](#attendance)). The meeting's own address never reaches any page: `getSessionDetails` returns only whether the viewer can join. Anyone else sees the RSVP button under How to join, and the Join link replaces it once they have a place.
- **RSVP and Join.** From 15 minutes before the start until the end (`canJoinNow` in `app/lib/rsvps.ts`), that button RSVPs and opens the Join link in a new tab in one click (`useRsvpAndJoin`). Browsers allow a new tab only during the click, so it opens first and goes on once the RSVP is saved; where new tabs are blocked, the page itself goes there. Sessions that are full, in person or without a link keep the ordinary button. The page follows the server's clock (`useNow`), so the button changes while the page is open.
- **Ended sessions can't be edited.** Once a published session ends, Edit is gone, `/members/host/:id` sends its hosts to the session's page, and saving or deleting is refused. Admins can still change it in the admin console.

## RSVPs

- RSVPs live only in the app: one click to RSVP and one to cancel (CAL-5). RSVPs open while a session is published and close when it ends. Replies to calendar invites aren't read back ([`feature-calendaring.md`](feature-calendaring.md#replies-to-invites)).
- `session_rsvps` holds the session, the member, the status (registered or waitlisted) and `created_at`. Reminders come from members' own calendars (CAL-6), so RSVPs store no reminder choice.
- **My Schedule** is the schedule page filtered to the member's RSVPs and the sessions they host (`?view=mine`), with the same search and filters.
- **Hosts are going.** Hosts and co-hosts never RSVP to their own sessions: they show as "Going · You're hosting", don't take places, and `rsvp()` returns `hosting` for them. Adding someone as a co-host removes their RSVP and moves the waitlist up into the freed place.
- **Hosts see who RSVPed.** View RSVPs opens a pop-up of the names, each linked to the member's profile, with the waitlist listed apart. Email RSVPs starts an email in the host's own email app with everyone going in BCC (not the waitlist), and offers the addresses to copy in case no email app opens. Past about 1,800 characters some email apps drop addresses, so the host copies them instead. Both load from `/members/schedule/:id/rsvps`, only for that session's hosts and co-hosts, and the addresses load only when a host clicks Email RSVPs (docs/strategy-security.md).
- **Capacity.** Sessions have no limit unless `max_participants` is set. The form doesn't set one, and saving it keeps a limit and waitlist the session already has. The capacity check and the insert happen in one transaction that locks the session row (`select … for update`), so two members can't take the last place at once.
- **Waitlist.** When a registered member cancels, or their account is deactivated before the session ends, the earliest waitlisted RSVP becomes registered. Calendaring treats a promotion like a new RSVP.
- **Taken off the calendar,** a session that hasn't ended loses its RSVPs and waitlist, so publishing it again doesn't re-invite them.

## Attendance

An RSVP doesn't mean someone came, and a "Session participants only" recording is for the people who came ([`feature-content.md`](feature-content.md)). So the app records who came, in `session_attendance`.

- **The Join link.** Members get `/members/schedule/:id/join` in place of the meeting's own address: on the session page and in their calendar invites. It sends hosts and members with a place on to the meeting (`joinSession` in `app/lib/attendance.server.ts`), and anyone else to the session's page to RSVP. A member with a place who follows it from 15 minutes before the start until the end is recorded; checking the link earlier doesn't count. Hosts are always counted as there, so they aren't recorded.
- **Signing in on the way.** The Join link sits outside the Members layout, so a visitor goes to `/sign-in?join=<id>`, which says they'll go straight to their session and sets a `join_return` cookie for an hour. The sign-in callback then goes to the Join link. Opening the sign-in page without `?join` clears the cookie.
- **Hosts tick off who came.** From 15 minutes before the start, View RSVPs puts a checkbox by each person, ticked for those who joined through the link, and an "Add someone who came" search (the co-host search's members) for people who came without an RSVP. Hosts can untick anyone. `marked_by` holds the host for ticks; `setAttendance` takes only the session's hosts, and adds only people with an RSVP or a ticket for the edition.
- **What it can't tell.** It records a click, not how long someone stayed. Someone who joins from an address passed around elsewhere isn't recorded until a host ticks them off.
- **In person** there's no link, so a registered RSVP counts as coming, as well as anyone a host ticks off.
- **Before the Join link,** sessions that had already started counted their registered RSVPs as attendance (migration `20261214050000_session_attendance`).
- Liminal Calendar's own event pages still show the meeting's address to people going ([`feature-liminal-calendar.md`](feature-liminal-calendar.md)); its sessions have no participants-only recordings on the Content page.

## Feedback after a session

Two feedback forms open when a session ends, replacing the last edition's Google Forms, beside a third for sharing the session's content (PRD FRM-1, FRM-3, FRM-4). Their questions live in `app/lib/feedback.ts`, and admins reword them, hide optional ones and add their own questions and sections in the console's Forms pages (`app/lib/form-wording.ts`, `app/lib/form-builder.ts`), as they do on the Host a Session form; email and session name aren't asked, since the app knows them.

- **Session Host Feedback** (`host_feedback`) goes to each host and co-host of a published session that has ended. Each host sends their own. Answering Yes to "Did any tensions arise" shows the Tension questions; answering No clears them.
- **Submit your session content** (`session_content`) also goes to each host and co-host, for sharing the session's files and recording on the Content page. It uses the same list, drafts and View and Edit as the other two, and has no voice note. `docs/feature-content.md` covers it.
- **Session Harvest** (`session_harvests`) is owed by each member with a registered RSVP, and only those count toward the badge. Any member may still harvest any ended session they didn't host, since some join without RSVPing: from "Share your Session Harvest" on the session's page. The Session Harvest page lists only sessions they RSVP'd to, plus any others once they've saved a draft or submitted a harvest, and tells members who didn't RSVP to use the session's page. Every question is optional, as on the Google Form. A session's hosts give host feedback instead, and its page links them there.
- **The same layout.** Both pages list **Forms to complete**, then **Submitted forms**, each with View (read-only answers, at `/members/feedback/<kind>/<session>/view`) and Edit. Both forms start with the voice note, then the questions.
- **Drafts.** Save as draft keeps an unfinished form, required questions included, in `feedback_drafts`. It stays under Forms to complete and in the badge's count until it's submitted, and so does a draft harvest for a session the member didn't RSVP to. Submitting deletes the draft, and a submitted form can't go back to one: Edit offers only Save changes. Only its author sees a draft. The table has no `log_change` triggers, so the Archive never holds one, and restoring a deleted session doesn't bring its drafts back.
- **Voice notes.** Both forms can carry a voice note, recorded in the browser (WebM in Chrome and Firefox, MP4 in Safari) or uploaded from a file such as a phone's voice memo, up to 15 minutes recorded or 25 MB uploaded. They upload to `/members/feedback/voice` and are stored under `voice/` in the media bucket, checked by their first bytes. They play only from `/members/feedback/voice/<key>`, to their uploader and to admins, never from the public `/media/` address. Replacing or removing one that was sent keeps the old file, which admins can play from the Archive ([`feature-admin-console.md`](feature-admin-console.md#the-archive)).
- **Members home.** A Session Host Feedback box appears once a session the member hosted has ended, and a Session Harvest box once any session they could harvest has. Each counts the forms they owe or have drafted and haven't submitted, with the same red badge as Updates ("1 New Form"). The boxes stay after every form is submitted, so members can go back to their answers. Admins can hide either form from Admin → Forms; its box and the session page's link to it then go, and its pages send members to Home ([`feature-admin-console.md`](feature-admin-console.md#the-members-forms)).
- Only published sessions of the current edition count.

### To do

- **Alert the Organizing Team to issues (FRM-4). Needs addressing before the event.** A host who reports tensions and answers "Yes, please email me to discuss" is saved, but nobody is told. The team needs an alert, by email or in the app. Email waits on the app's Postmark sending code ([`config-postmark.md`](config-postmark.md)).
- **Admins see responses (FRM-5).** The console has no page for host feedback or harvests yet, nor a CSV export.
- **Email the forms.** Members should get each form by email when a session ends. This waits on the app's Postmark sending code too.
- **Say how answers are used.** Once the team decides how it uses, shares and keeps answers and voice notes, both forms must tell members before they submit. It's on [Lauren's to-do list](todo-lauren.md).

## Open questions

- Are copies linked by `series_id`, and if so, does anything beyond "Also on" links use the link?
- Do copies share pre-reading files, or does each copy get its own?
