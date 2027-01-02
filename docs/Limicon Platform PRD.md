# Limicon Platform PRD

Nov 5, 2026 · @Naryan · Updated Nov 12, 2026

Limicon gets one integrated web app, installable on phones as a PWA, that replaces Wix, Airtable, Google Calendar, Google Forms, Google Drive and YouTube. Registration is expected to open in January 2027, so ticketing ships first and the sessions calendar follows before the event.

## About Limicon

Limicon is an open-space convention that runs for about four weeks each spring around the equinox. More than 90% of it happens online, with a few local in-person gatherings, mostly in Canada. Participants join from around the world. Anyone with a ticket can host a session, and sessions appear on the calendar without approval. The 2027 dates are not set yet.

The Organizing Team works in Eastern time across all four US time zones. The app shows every time in the viewer's own time zone.

**Who builds it**

- **Lead builder:** builds the app and co-owns the repository.
- **James:** coding expert and repository co-owner. He reviews, approves and troubleshoots.
- **Naryan:** vibe-coding coach.
- **Megan:** data architecture support.

The team decides the foundation (database, hosting, data architecture) together. Visual design comes from a collective design session, and the lead builder implements it.

## Goals and success measures

**Problems today**

- Members sign in to several platforms: Wix, Airtable, Hylo, Miro, Castalia, Google Forms and YouTube.
- The Google Calendar embed lags behind session changes.
- Hosts submit sessions in Airtable, then use separate Google Forms for content, feedback and session harvest.
- Organizers run tickets in Wix and sessions in Airtable, so registrations and sessions do not connect.
- Hosts cannot edit a session after they submit it.
- Recordings reach the Organizing Team by email. The lead builder downloads each one and uploads it to YouTube.
- Much of the work behind Limicon is invisible at Happy Money, especially behind-the-scenes work.

**Goals**

1. One account per person, with Google sign-in or email, that stays signed in and carries over year to year.
2. Ticketing with fixed tiers and discount codes, paid through Transdisciplinary Leadership Review's Stripe account.
3. A sessions calendar where hosts submit and edit sessions and attendees browse, RSVP and keep a personal schedule.
4. Calendar changes reach attendees within seconds, with an email when a session they joined changes time.
5. Every Limicon tool lives inside the app except Miro and Castalia, which stay as external links.
6. Session content, recordings and harvests live on a searchable Content tab instead of Drive and YouTube.
7. The app records contributions so Happy Money can recognize work people do not see.
8. Running costs stay between $20 and $100 a month.
9. The build stays simple enough for one lead builder to maintain, with team support.

**Success measures**

| Measure | Target |
| --- | --- |
| Platforms a member signs in to for core Limicon activity | 1 (plus external Miro and Castalia links) |
| Delay between a host saving a session change and the calendar showing it | Under 10 seconds |
| Members who complete registration without organizer help | 95% |
| Sessions submitted through the app rather than Airtable | 100% |
| Google Forms in use for Limicon | 0 |
| Recordings moved by hand by an organizer | 0 once built-in video ships (Phase 3) |
| Monthly running cost | $20 to $100 |

## Users and roles

| Role | Who | Can do |
| --- | --- | --- |
| Public | Anyone without an account | Read the public pages. Join the mailing list. Create an account and buy a ticket. See session titles only. |
| Registered | Account holder with a ticket for the current edition | Everything Public can do, plus the Members area: calendar, RSVP, My Schedule, host a session, forms, profile, directory, messages, Content tab. |
| Session Host | Registered member who created or co-hosts a session | Create, edit, unpublish and delete their own sessions. See their RSVP list. Email their registrants. Set privacy and recording options. |
| Alumni | Account holder whose tickets are all for past editions | Their own account, messages and contacts, plus members and content tagged with the editions they attended. Nothing from editions they did not attend, including the current one. |
| Volunteer | Member helping with a specific project, such as Stewardship | Permissions to be defined per project (see Open questions). |
| Admin | Organizing Team (seven people today) | Everything. Admins can make anyone an admin but can only remove admin status from themselves. |
| Other roles | People helping with one part of Limicon, such as a Bookkeeper | What their roles allow, added together: see orders and money, edit settings, view and reply to team@limicon.org emails, send emails from team@limicon.org, edit the website, or post updates to the website (add content but not remove it). Admins define these roles. |

**Access rules**

- Each person needs their own account and ticket. There is no guest checkout and no multi-seat purchase.
- Anyone can create an account, but an account alone opens nothing in the Members area. A ticket for an edition unlocks that edition's Members area. People can register at any time, including during the event.
- The Members link stays in the menu for everyone. Choosing it without a ticket for the current edition opens a message saying a Limicon ticket is needed, with a link to get one, and a sign-in link for visitors who aren't signed in. Opening a members-only address directly shows the same message.
- Admin access is built as named permissions on top of a single Admin role. The team can then split permissions later without a schema change.

## Scope and phases

This PRD covers Phases 0 to 2 in detail. Phases 3 and 4 appear as a roadmap.

| Phase | Contents | Target |
| --- | --- | --- |
| 0. Bedrock | PRD, design guide (from the collective design session), development plan, technology selection, repo and delivery setup, coordination process (project board, bug and feedback intake) | November to December 2026 |
| 1A. Registration | Public pages, admin site editing, accounts, ticketing with discount codes, mailing list, contact migration, contribution log | When registration opens (expected January 2027) |
| 1B. Sessions | Host a Session, sessions calendar, My Schedule, notifications, session forms (harvest, content, host feedback), Members area | Before the calendar opens |
| 2. Personalization | Profiles, directory, messaging, surveys, Content tab, Stitchfest portal, contribution report | Before the event |
| 3. Wish list | Built-in video rooms with automatic recording, AI harvesting and summaries, Announcements tab, participant matching, recognition and bounty system, Liminal Calendar import, network map | After launch, by consensus |
| 4. Fine-tuning | Finalize the session form after the AI consensus. End-to-end test of the ticket, host, edit, attend, content and feedback flows | Before the event |

A January prototype covers sign-in, Stripe checkout in test mode, hosting a session, and the calendar with RSVP. Testing runs throughout the build: weekly in the tech group, every two weeks with the Organizing Team, and ad hoc in between.

During the event, admins add relevant Liminal Calendar events to the Limicon calendar. The Members area does not link to the Liminal Calendar, which covers events outside Limicon's month.

**Out of scope for now**

- Automatic import from the Liminal Calendar. The data model keeps sessions exportable so an integration can follow.
- Native iOS and Android apps. The mobile experience is a PWA.
- AI recording, transcription and summaries. Phase 1 stores each session's consent choices so Phase 3 can use them.
- Running the Happy Money and Stitchfest votes. These happen live on a call. The app supplies the information they need (see Open questions).

## Technology

| Area | Choice |
| --- | --- |
| Framework | React Router 8, in TypeScript |
| Database, sign-in, file storage, realtime | Supabase, in the `us-east-1` (North Virginia) region |
| Database access | Server code connects through Cloudflare Hyperdrive, which reaches Supabase through its session pooler, with an ordinary Postgres driver, and checks permissions itself on every read and write. The browser never queries the database. Row-level security is enabled on every table with no policies, so nothing else can read the tables. |
| Hosting | Cloudflare Workers, with the placement hint `aws:us-east-1` so the app runs next to the database |
| Payments | Stripe Checkout in USD, through the Stripe account of Transdisciplinary Leadership Review, a business that takes payments for Limicon rather than Limicon having its own. Buyers see that name on Stripe's page and receipt. The statement descriptor stays "Transdisciplinary Lead East York". |
| Email | Postmark, for both transactional and marketing email, in separate message streams. Sent from team@limicon.org on the limicon.org domain, which Limicon controls |
| AI | The Claude API (Anthropic), called from server code, for matching members to a search on All members |
| App install | PWA |

[`selection-frontend.md`](selection-frontend.md), [`selection-hosting.md`](selection-hosting.md), [`selection-database.md`](selection-database.md) and [`selection-email.md`](selection-email.md) compare the options in detail.

## Phase 1A requirements: registration

### Accounts and sign-in

- **AUTH-1** Sign up and sign in with Google or with email (magic link or password; the team picks one in Phase 0).
- **AUTH-2** Sessions persist for at least 30 days on a device so members stay signed in.
- **AUTH-3** One account per person. Accounts persist across years and keep their history.
- **AUTH-4** Members can reset access themselves and deactivate their account. Deactivating closes the account, and the Organizing Team keeps its record; only the team can reactivate it. A deactivated account, whoever deactivated it, loses its roles, with the reason "Account was deactivated". For sessions that haven't ended, the ones it hosts come off the calendar, it stops co-hosting others, and its RSVPs are cancelled. The button says "Deactivate my account" because "delete" would suggest that the data is erased.
- **AUTH-5** Access beyond membership comes from roles: a name and a set of privileges, which admins define in the console. A person may hold several roles, and their privileges add up. All admins hold the built-in Admin role. Admins can give anyone any role, including Admin, but can only remove admin status from themselves. Removing anyone from a role needs a short reason, kept with who removed whom and when for admins to read. A person's roles show beside their name.

### Registration and ticketing

- **REG-1** A visitor registers and pays without an account, then connects an email; verifying it creates the account and gives the ticket. The steps are: contact info; two required questions; the ticket and agreements; payment; connecting an email; a welcome and choosing an experience; and a welcome tour that includes features hidden until they're needed. The profile comes afterwards, from the Members home. Returning members can sign in first to have their details filled in; from 2028, visitors are asked whether they're new or returning. Anyone who stops partway returns to their step.
- **REG-2** The registration form collects:
  - first and last name (the email comes after paying)
  - mailing address, optional
  - location (city, state or province, country)
  - how they heard about Limicon, and what they can contribute, both required
  - agreement to the Code of Conduct and the Privacy Policy
  - a confirmation that they will check the website and FAQ before emailing questions

  Agreements store a timestamp. Admins can reword, reorder and remove these questions, and add short answers, long answers, checkboxes, headlines and paragraph text. The name always comes first.
- **REG-3** Ticket tiers are fixed and all give the same access. 2026 tiers were Community $25, Standard $50, Abundant $100 and Benefactor $200. Admins set the tier names and prices for each edition.
- **REG-4** The tier picker shows admin-editable text above the tiers. By default it says:
  - Limicon aims to be financially accessible.
  - Anyone who can't pay can email team@limicon.org for a discount code.
  - Anyone who wants to give more than the Benefactor tier can get in touch.
  - Card statements show "Transdisciplinary Lead East York".
- **REG-5** Discount codes: admins create codes as a percentage or fixed amount off, with an optional expiry, usage limit and tier restriction. Admins can also create a single-use code for one person. A 100% code completes registration without payment.
- **REG-6** Payment runs through Stripe Checkout. The app records the tier, amount paid, discount code and edition.
- **REG-7** A completed ticket unlocks the Members area for that edition. A confirmation email goes out automatically, and Stripe sends the receipt.
- **REG-8** Refunds are requested by email to team@limicon.org. Admins mark a ticket refunded in the console, and Stripe issues the refund.
- **REG-9** Admins can view all registrations and issue comp tickets. A comp ticket's holder goes through every registration step but choosing a ticket and paying. The Members area opens once they've answered the questions and accepted the agreements.
- **REG-10** Admins can open and close registration. When it is closed, the page shows a message and a mailing list sign-up.

### Contacts and migration

- **MIG-1** All existing contacts move into the app: Wix contacts, mailing list sign-ups and past ticket holders.
- **MIG-2** Past ticket holders get a ticket record for each edition they attended, marked as imported. This gives them alumni access and the year tags (for example Limicon 2026).
- **MIG-3** Admins can tag contacts and filter and export by tag and edition.

### Public pages and site editing

- **PUB-1** The public pages are Home, Invitation, Co-Create, History, FAQ, Contact, Accessibility, Privacy Policy, Code of Conduct and any other policies admins add.
  - Co-Create keeps its Meetings, Sessions and Open Space Technology Principles sections.
  - History keeps the 2024 and 2025 content as it is, and adds 2026.
- **PUB-2** Admins have full editing rights over site content without code: page text, images, links, page order and menu items, and publish or unpublish.
- **PUB-3** The mailing list form stores emails in the app and lets admins export them.
- **PUB-4** The Contact form sends to team@limicon.org.
- **PUB-5** The Accessibility page teaches visitors how to adjust their device and browser settings to suit their needs.
- **PUB-6** The visual design follows the design guide from the collective design session. It is a fresh design, not a copy of the Wix site.

### Contribution log

Happy Money pays admins and volunteers for the work of running Limicon, so the contribution log records that work only. General conference participation is not a contribution.

- **CON-1** From launch, the app records contribution activity by admins and volunteers on the Limicon container. This covers:
  - edits to site content and pages
  - newsletters and announcements
  - answers to questions about Limicon itself (not about a specific session)
  - posts and replies about the Limicon container
  - data exports and analysis, discount codes, comp tickets and moderation actions
  - time spent on these tasks, where the app can measure it
- **CON-2** The team records anything the app cannot capture by hand, as it does today.
- **CON-3** The app may also record general participation (sessions hosted, RSVPs, forms and posts) for event statistics. This is kept apart from contributions, and the privacy notice tells members it is recorded.

## Phase 1B requirements: sessions

### Session submission (Host a Session)

- **SES-1** Registered members open the Host a Session form from the Members area.
- **SES-2** Before the form unlocks, the host must open the host guidelines, scroll to the end and click to accept them. The acceptance is stored with a timestamp. Hosts accept once per edition. Admins can edit the guidelines.
- **SES-3** Hosts can save a draft, publish, edit and delete their own sessions, until a published session ends. They can duplicate an ended one to host it again. There is no approval step and no limit on the number of sessions.
- **SES-4** Published sessions appear on the calendar immediately. Admins can unpublish or edit any session.
- **SES-5** Hosts can add co-hosts who are registered members.
- **SES-6** Publishing requires a title, at least one session type besides In-Person, a date, start time and length, and whether the host will record. A session can be published without a meeting link. The session page then shows "Link coming soon", and the host gets a reminder to add the link.
- **SES-7** The form offers help to hosts without a video room, pointing them to team@limicon.org for a shared room.
- **SES-8** Hosts choose a privacy option and an AI consent option. The final wording of both waits for the AI consensus (see AI and privacy).
- **SES-9** Withdrawn (2026-11-28): Organizing Team meetings are ordinary sessions, repeating where they recur, with no separate co-creation flag.
- **SES-10** Validation runs on the server.

### Sessions calendar and RSVP

- **CAL-1** Three views: three-day, month and chronological list. Each member's last-picked view is their default, and the admin console counts how many members use each.
- **CAL-2** Filter and search by day, week, session type and keyword.
- **CAL-11** Sessions are color-coded by session type, with a legend. Each session also shows its types' names, so the coding doesn't rely on color alone. Session type is also a filter.
- **CAL-3** Times display in the viewer's time zone, with a selector in their Settings to change it. The server stores UTC and each session's time zone. Daylight-saving changes during the event window display correctly for every viewer.
- **CAL-4** Any create, edit or cancel shows on every open calendar within 10 seconds, without a page reload. Open calendar pages check for changes every 10 seconds while they're visible, and reload their data when something changed.
- **CAL-5** Members RSVP and cancel an RSVP in one click. Sessions have no participant limit. An online session's meeting link shows only to members with a place and its hosts. From 15 minutes before the start, RSVPing also opens it. Hosts can see who RSVPed, with links to their profiles, and start an email to everyone going, in BCC.
- **CAL-6** Reminders before a session come from the member's own calendar, once the session is on it (CAL-8), with the notification settings they already use there. Limicon doesn't send its own reminder emails.
- **CAL-7** My Schedule lists the sessions a member joined and updates the moment they RSVP.
- **CAL-8** Members subscribe to My Schedule through an ICS feed and add single sessions to Google, Apple or Outlook calendars.
- **CAL-9** Admins can turn the Host a Session form on and off. The calendar is always visible to members. When the form is off, Host a session stays in its place but grayed out, and members can't start a new session; admins always can. Once Limicon ends, the form turns off by itself and members' Schedule is grayed out too, and the Members home page sends them to Liminal Calendar for year-round events.
- **CAL-10** Session detail pages show:
  - description and session types
  - host and time
  - the meeting link, to members with a place and the hosts only
  - the privacy option and RSVP count

### Notifications

- **NOT-1** Everyone who RSVPed learns when a session changes date or time, or is cancelled, from their Google Calendar invite's update email. The app sends no email of its own for it, so nobody gets two.
- **NOT-2** Members get reminders before sessions they RSVPed to through their own calendars (CAL-6), not by email from Limicon.
- **NOT-3** Hosts get a reminder before each session they host, including a prompt to add the meeting link if it is missing.
- **NOT-4** Hosts get a reminder a day before each session they host, thanking them for co-creating Limicon and linking the host guidelines. After the session, they get a thank-you with a link to its host feedback form. Their calendar invite confirms a published session.
- **NOT-5** Ticket holders get event-level emails that admins schedule, such as the opening reminder. They do not get a reminder for every session.
- **NOT-6** Members control marketing email preferences. Transactional email always sends.

### Session forms

These in-app forms replace the Google Forms. Admins can edit their questions.

- **FRM-1 Session Participant Feedback.** Members registered for a session get it when the session ends, by email and on the Members home page. Any other member can also fill it in, from the page of any session that has ended, since some join without RSVPing. The session is filled in automatically. Members can answer in writing, with a voice note, or both. It asks:
  - one takeaway
  - what they would like to feed back into the system
  - what they felt attracted towards or repelled by
  - the session summed up in one word
- **FRM-2 Session Content.** Hosts upload slides, documents, recordings and transcripts, or link to them, to share with members. Uploads attach to the session and appear on the Content tab.
- **FRM-3 Host Feedback.** Only the session's hosts can fill it in. Host and session are filled in automatically. It asks:
  - number of participants
  - general feedback (paragraph)
  - what the experience was like (check all that apply): had fun, felt nervous or anxious, met my expectations, didn't meet my expectations, went according to my plan, strayed wildly from my plan, made meaningful connections, received meaningful insights or learnings, other
  - how it went (paragraph)
  - feedback for organizers (paragraph)
  - whether any tensions arose
- **FRM-4** If a host reports tensions, the form asks:
  - which tensions (check all that apply): interruptions, disrespectful behavior, unsolicited feedback or critiques, conflicts among participants, other
  - a description of what happened
  - whether they want support from the Organizing Team

  A request for support alerts admins who hold the moderation permission.
- **FRM-5** Admins see all responses in the console and export them as CSV.
- **FRM-6** Members can save the harvest and host feedback forms as drafts, which keep their notification until submitted, and can view and edit what they submitted. Both forms take a voice note.
- **FRM-7** The harvest and host feedback forms tell members how their information is used, once the team decides.
- **FRM-8 Incident Report.** Any member can send one from the Members home page. The form shows the Code of Conduct and says who can read the report. Admins are notified in the app, read it in the console and record how it was addressed.

### Members area

- **MEM-1** The Members home links to the calendar, My Schedule, Host a Session, the session forms, the Content tab (Phase 2), the directory and messages (Phase 2), and Accessibility.
- **MEM-2** Miro, Castalia and any other external links appear for members. Admins add, name, order and remove the links for each edition.
- **MEM-3** Host guidance, tips, session attributes and the session boilerplate from today's Host a Session page live in the Members area.
- **MEM-4** The Members area is a site within the site, with its own look and its own menu: Home, Announcements, Schedule, Host a session and Community. None of its sections appear on the public website, whose menu has only a Members link.

### Admin console

- **ADM-1** The admin console has tabs for users and contacts, tickets, discount codes, sessions, forms, emails, site content, reports, and permissions.
- **ADM-2** Admins can export users, registrations, sessions and form responses as CSV.

## Session form fields

The session editor is shared for host create, host edit and admin edit. It adapts the editor from the Festival for Re-imagining the Economy site. The privacy and AI fields stay provisional until the AI consensus.

| Field | Control | Required | Rules and notes |
| --- | --- | --- | --- |
| Session title | Text | Yes | Maximum 60 characters, with a live counter |
| About this session | Textarea | No | What participants should expect, with any links to materials and references |
| Intention | Textarea | No | Purpose or hoped-for takeaways |
| Session type | Drop-down list, one or more | Yes to publish, including one besides In-Person | Speaker/Presentation, Dialog/Inquiry, Collaborating/Building, Limicon Meta, Practice/Ritual, Connecting/Relating, Fun!, In-Person, listed by name only. In-Person sessions show a city and a venue note instead of a meeting link |
| Participant experience | Drop-down list, any number | No | Breakouts used, No late arrivals, Bots allowed (participants' own AI note-takers), OK to listen, Kid friendly |
| Date | Date picker | Yes to publish | Within the event window set by admins |
| Start time and length | Time picker and minutes | Yes to publish | 15 minutes to 12 hours, so a session can run past midnight. Entered in the host's time zone, stored in UTC; the end is the start plus the length |
| Time zone | Select | Yes | Defaults to the host's browser time zone |
| Meeting link | URL | No | Shown only to members with a place and the hosts. Warn on invalid or non-https links |
| Meeting recorded | Yes or No | Yes to publish | Yes asks who the recording is shared with: session participants only, this edition's Limicon members, or public. No stores the session as private |
| AI Assistant consent | Select and checkboxes | Yes | See AI and privacy |
| Co-hosts | Member search | No | Registered members only |
| Pre-reading | Links and file uploads | No | PDF, DOC, DOCX, TXT; 10 MB maximum per file |
| Cover image | Image upload | No | Any photo the browser opens; the host zooms and places it in a square, or fits it whole, and it's saved as an 800 × 800 JPEG. Without one, the schedule shows the host's profile picture, then the event's image, then Limicon's logo |
| Status (admin only) | Select | n/a | Unpublished or published |

**Actions on the form**

- Save draft: stores the session unpublished and skips publish-only validation.
- Publish to calendar: validates the publish-required fields, then sets the status to published.
- Delete session: hosts can delete their own sessions after a confirmation, which says they won't be able to undo it, says who loses their place, and points to taking the session off the calendar to keep a draft. Members holding a calendar invite get Google's cancellation. Cancelling a session means taking it off the calendar, which unpublishes it. A warning comes first, and if the session hasn't ended, its RSVPs are removed.

## Phase 2 requirements

### Profiles and directory

- **PRO-1** Profile fields: first and last name, photo, location, bio (150 characters), extended bio (up to 1,000 words), links, keywords, and organizations. Members can also add a song, which plays when their profile opens and which viewers can mute.
- **PRO-2** A members-only directory with search by name and keyword. Emails never appear in the directory.
- **PRO-3** Each member controls whether they appear in the directory and whether others can message them. Both default to on. They also choose whether their profile shows their recent activity (on by default) and their RSVPs (off by default).
- **PRO-4** Current members see current members. Alumni see members tagged with the editions they attended. Profiles are never public.
- **PRO-5** Members can view the whole Limicon group, the way a Facebook group lists its people: first everyone caring for Limicon (admins, caretakers and other roles), grouped by role, then a section with all members. Each person's roles show beside their name, on their profile and wherever their name appears.

### Messaging and discussion

- **MSG-1** One-to-one direct messages between members who allow messages, with unread indicators and email notification preferences.
- **MSG-2** Group conversations that any member can create, with a title, replies and emoji reactions.
- **MSG-3** A discussion feed with an admin-only announcements channel and a member channel for requests and offers.
- **MSG-4** The Organizing Team moderates together and informally, guided by the Code of Conduct. Members can report Community posts and comments, and send incident reports. Private messages can't be reported; a member who wants the team to see one emails a screenshot to team@limicon.org. Admins can mute or deactivate an account.
- **MSG-5** Private messages are visible only to the people in the chat. The app never shows them to admins.
- **MSG-6** Alumni keep their own messages and contacts from the editions they attended.

### Content tab

- **CNT-1** Sessions are listed in chronological order, with search and filters by edition and session type.
- **CNT-2** Each session page gathers the session details, content uploads (FRM-2), recordings and harvest highlights. What it shows is limited to what the session's privacy option allows.
- **CNT-3** Recordings play on the site. YouTube embeds remain a fallback if video hosting costs exceed the budget.
- **CNT-4** Each edition's content stays available to the members of that edition, including as alumni.

### Surveys

The host feedback survey (FRM-3), emailed to hosts after each session, is the only survey Limicon runs.

- **FBK-1** Admins can build further surveys from text, rating and multiple-choice questions and attach them to the event or to a session, if the team adds one later.
- **FBK-2** Admins see responses in the console and export them as CSV.

### Stitchfest

Stitchfest gives members with outside projects a set time to present, after which participants vote to fund them.

- **STI-1** A Stitchfest information page.
- **STI-2** A submission form for registered members to propose a project.
- **STI-3** Admins review submissions, accept presenters and set each presenter's time slot, which appears on the calendar.
- **STI-4** Admins export submissions and the presenter lineup.

### Contribution report

- **CON-4** Admins see a contribution report per person and per edition, built from the contribution log, to support the Happy Money discussion. Only admins can see it.
- **CON-5** Happy Money voting stays live on the closing call. The app supplies the report, not the vote.

## Phase 3 roadmap

- **Built-in video rooms.** Hosts run sessions inside Limicon instead of on their own Zoom. Hosts would no longer need a paid account, organizers could set accessibility options, and recordings and transcripts would flow straight to the Content tab. Cost against the budget needs a check first.
- **AI harvesting and summaries,** within each session's consent:
  - transcripts, speaker insights and key takeaways on the Content tab
  - an Announcements tab with Today at Limicon, daily themes, tensions, proposed action items and open questions
- **Participant matching and session recommendations.**
- **Recognition and bounty system** that builds on the contribution log.
- **Liminal Calendar import** and a network map.

## Data model

The model separates an account (a person, permanent) from a ticket (a person's participation in one edition). Each Limicon year is an edition. The names below are a starting point for the Phase 0 data architecture review.

| Table | Purpose | Key fields |
| --- | --- | --- |
| profiles | One row per person, linked to the auth account | name, photo, location, bio, extended bio, links, keywords, time zone, allow\_messages, show\_in\_directory, show\_rsvps, show\_activity, music\_key, deactivated\_at, deactivated\_by |
| admin\_roles | Named sets of admin privileges | key, name, privileges, built\_in |
| admin\_permissions | Who holds which roles (several each) | profile, role, granted\_by, granted\_at |
| admin\_user\_notes | Private notes admins keep about a person | profile, author, body, created\_at |
| change\_log | The archive: every change to the tables admins manage, with deleted rows kept to restore | at, actor, table, row, action, old row, new row, transaction, restored\_at, restored\_by |
| guest\_registrations | Registrations without an account, until an email is connected (REG-1) | edition, secret, name, answers, tier, email, payer\_email |
| comp\_invitations | Comp tickets waiting for an email's first sign-in (REG-9) | email, edition, tier, invited\_by, invited\_at |
| editions | One row per Limicon year | year, name, teaser, start and end with their time zones, image, about (rich text), start and end dates, registration\_open, calendar\_open |
| edition\_links | External links for members per edition (MEM-2) | edition, label, url, sort order |
| ticket\_tiers | Tiers per edition | edition, name, price, sort order |
| discount\_codes | Admin-created coupon codes per edition | edition, code, kind (percent or amount), value, max\_uses, active; expires\_at and tier restriction to come |
| orders | A purchase of one ticket, for the buyer; one paid or comp order per person per edition | edition, buyer, tier, status (pending, paid, comp or refunded), amount, discount code and the amount it took off, stripe\_session\_id |
| tickets | A person's registration for an edition | profile, edition, order (which holds the discount code), tier, amount\_paid, stripe\_session\_id, status, imported |
| registration\_fields | The registration form's fields after the name, which admins edit | edition, key, kind (short, long, checkbox, headline or paragraph), label, help, required, link, sort order |
| registration\_answers | Answers to registration questions, given before paying | profile, edition, question (a field's key), answer, answered\_at (when agreed, for agreements) |
| registrations | Each person's place in registering for an edition | profile, edition, tier, questions\_saved\_at, welcome\_step, tour\_stop |
| contacts, contact\_tags | Migrated and mailing list contacts | email, name, source, tags |
| sessions | A session | edition, title, description, intention, session types, online or in person, start, end, time zone, meeting\_link, privacy\_option, ai\_consent fields, status |
| session\_hosts | Host and co-host link | session, profile, role |
| host\_guideline\_acceptances | Guideline sign-off | profile, edition, accepted\_at |
| session\_rsvps | Attendance | session, profile, status (always registered), wants\_reminder, created\_at |
| session\_resources | Pre-reading, content uploads and recordings | session, kind, title, url or file path, visibility |
| forms, form\_questions, form\_responses | Harvest, host feedback, content and surveys | scope (event or session), question type, answer, respondent |
| notifications\_log | Email sent, for idempotency | profile, type, session, sent\_at |
| activity\_log | Contribution log | profile, edition, action type, target, duration where known, created\_at |
| chats, chat\_group\_members, chat\_messages, chat\_message\_reactions | Private chats, between two members or in a group | both members and the last message each has read, or the group's name and, for each person, where they joined and the last message they've read; sender, body, picture, created\_at; each person's reaction to a message |
| community\_post\_likes, community\_comment\_likes | Emoji reactions to Community posts and comments | post or comment, profile, reaction, created\_at |
| community\_reports | Code of Conduct reports of Community posts and comments, with the text, photo and names copied in | kind, reporter, subject, text, when written, how addressed, by whom, when |
| incident\_reports | Incident reports, with names and the reporter's email copied in | reporter, contact choice, the form's answers, how addressed, by whom, when |
| stitchfest\_submissions | Stitchfest portal | profile, edition, project fields, status, presentation slot |
| site\_pages | The public website's pages, built from sections | slug, title, menu label, in menu, menu position, published, sections (text, image, image and text, columns, buttons, event) |
| site\_documents | The policies, added and edited in the console | slug, title, body (rich text), updated\_by |
| faq\_entries | The public FAQ, edited in the console | question, answer, published, sort order, updated\_by |
| update\_posts, update\_post\_likes, update\_comment\_likes, update\_comments, update\_comment\_edits, update\_last\_seen | The Members area's Announcements page | post title, body (rich text), template, author; emoji reactions; comments, with an optional picture; each comment edit's text and picture before and after, reviewed\_at; when each member last opened Announcements |
| update\_templates | Templates for Announcements posts; the Archive keeps earlier versions | author, name, post title, body (rich text), updated\_at |
| mailing\_list | Public sign-ups | email, source, subscribed\_at |

**Rules**

- Server code checks every read and write against the member's role and editions, so a member reads only what those allow. Row-level security is enabled on every table with no policies, which blocks every other route to the data.
- The meeting link is sent only to members with a place at the session and its hosts.
- Session times are stored in UTC with the session's time zone.
- Deactivating an account keeps its rows (AUTH-4). Its profile is hidden from other members, and its posts and comments stay with the person's name. The team still decides how to handle legal requests to erase someone's data.

## AI and privacy

Phase 1 collects each host's AI consent choices and stores them with the session. No AI feature ships until the AI co-creation sessions reach consensus. The team still has to decide how involved AI will be, and the session form will be reviewed after that. Until then the consent fields follow Lauren's proposal.

**Consent fields on every session (provisional)**

| Question | Answer | Effect |
| --- | --- | --- |
| May the Limicon AI Assistant attend this session? | Yes or No | No ends the questions. Without the assistant, Limicon cannot record or transcribe the session. |
| Which permissions are granted? | Recording, transcription, full analysis, anonymized analysis, anonymized themes only (select all that apply) | The assistant may do only what is checked. |

**Rules**

- The consent section opens with a plain headline. It says what the assistant does and that it acts only within the host's permissions.
- Hosts can change consent until the session starts. Each change is logged with the time and the person.
- Any AI feature must read the session's stored permissions before it acts. Where only anonymized output is allowed, it removes names and avoids direct quotes. It skips sessions where it is not permitted.
- Recordings and transcripts are stored privately and shown only at the level the host chose.

**Privacy and compliance**

- Members accept the Privacy Policy and the Code of Conduct at registration, and the timestamp is stored.
- Limicon serves a global audience. The team confirms which laws the Privacy Policy names (for example GDPR, CCPA and PIPEDA). It also sets retention periods for recordings, transcripts, messages and the contribution log.

## Non-functional requirements

| Area | Requirement |
| --- | --- |
| Scale | Supports 700 registered members, with about 400 expected. The calendar stays fast with 500 sessions and several hundred members browsing at once. |
| Cost | Total running cost of $20 to $100 a month across hosting, database, storage and email. Video storage and streaming are checked against this budget before Phase 2. |
| Platform | Responsive web app, installable as a PWA on iOS, Android and desktop. Current versions of Chrome, Safari, Firefox and Edge. |
| PWA | Web manifest and icons, a service worker that caches the app shell, and My Schedule readable offline. Push notifications are optional and follow platform support. |
| Performance | Pages usable in under 3 seconds on a mid-range phone over 4G. Calendar changes visible to others within 10 seconds. |
| Availability | No planned downtime during the event window. Daily database backups with a tested restore. |
| Accessibility | The build targets WCAG 2.2 AA: keyboard navigation, screen reader labels, sufficient contrast, reduced-motion support. Limicon has made no public commitment to a standard. |
| Security | Server code checks permissions on every read and write, and row-level security with no policies on every table blocks all other access. Stripe handles card data, and the app stores no card numbers. Stripe webhooks are verified by signature. Secrets live in the host's environment settings, never in the repo. |
| Privacy | Least-privilege data access. Admins see only what their permissions cover. Meeting links and profiles are visible to ticketed members only. |
| Email | Sent from team@limicon.org with SPF, DKIM and DMARC set up on limicon.org. One-click unsubscribe on marketing email. |
| Global use | All times shown in the viewer's time zone. Interface in English for 2027, with text kept in a translation-ready structure. |
| Maintainability | Typed code, automated tests on the registration, ticketing and calendar flows, preview deployments for every change, and a short runbook for organizers. |
| Observability | Error tracking and an admin view of failed emails and failed payments. |

## Open questions

| # | Question | Owner |
| --- | --- | --- |
| 1 | What are the 2027 event dates and the registration opening date? | Organizing Team |
| 2 | Admin permission levels: which permissions exist (for example team inbox, site content, finance) and who holds each? | Organizing Team meeting |
| 3 | Volunteer roles such as Stewardship: which projects are there, and what can each see and do? | Organizing Team meeting |
| 4 | Which Hylo functions (proposals, projects, requests and offers, feed, DMs) must Phase 2 replace? | Organizing Team |
| 5 | How involved can AI be, and what is the final session form wording for privacy and AI consent? | AI co-creation sessions |
| 6 | When do the AI sessions conclude, and who records the consensus? | Organizing Team |
| 7 | What fields does a Stitchfest submission need, is the Stitchfest page public or members-only, and does its vote happen in the app or on the live call? | Organizing Team |
| 8 | Can contact and purchase records be shared with AI tools during the migration? | Organizing Team |
| 9 | Do recordings move into Limicon storage, and at what cost per month? | Lead builder, James |
| 10 | Magic link or password for email sign-in? | Team, Phase 0 |
| 11 | Which laws does the Privacy Policy name, and how long are recordings, transcripts, messages and the contribution log kept? The Privacy Policy and Code of Conduct are based on the February 2026 texts until both are revised for 2027. A later "Last updated" date only shows when a policy was last saved, not that it has been revised. | Organizing Team |