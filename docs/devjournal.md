# devjournal - the limicon-app team development journal

This journal keeps humans, and secondarily agents, up to date on significant code changes and architectural decisions.

Each entry: **Date** | **Author** | **Title**, followed by at most 360 characters of description, usually one sentence. Author is the person, plus `(with <agent>)` when an agent helped. Most recent first. When a rebase conflicts here, keep both entries, in date order, with their original dates.

---

## 2027-01-02 | Lauren (with Opus 5.6) | Admins can tick off who came to a session

Admins tick and untick people for members with View RSVPs on the console's Sessions page, but never themselves, which would open participants-only recordings. The checkboxes now appear once a session starts, and people who joined early are listed first with a note ([`feature-sessions.md`](feature-sessions.md#attendance)).

## 2027-01-02 | Lauren (with Opus 5.6) | Hosts can duplicate an ended session

Duplicate opens a new session's form filled in from one that has ended, for hosts who want to hold it again. Only the date is left to choose ([`feature-sessions.md`](feature-sessions.md#repeating-sessions)).

## 2027-01-02 | Lauren (with Opus 5.6) | Host guidelines are editable, and saved sessions can repeat

Admins edit the Host Guidelines under Policies. Hosts can set "Does this session repeat?" on a saved session, and admins can reword it. Profiles have no banner; the database keeps the ones members chose. Register is in the public menu instead of on the dock ([`feature-sessions.md`](feature-sessions.md#repeating-sessions)).

## 2027-01-02 | Lauren (with Opus 5.6) | Three contact subjects, and a contact form for members

The contact form, team inbox and Tasks sort by General Questions, Tech & Accessibility, and Concern or Tension. Earlier emails, tasks and inbox settings moved to the closest one. Members open the same letter from Contact in their menu. Gmail filters on the old "Contact Form: …" subjects need updating ([`feature-admin-console.md`](feature-admin-console.md#the-footer)).

## 2026-12-31 | Lauren (with Opus 5.6) | Sign-in, public forms and removed photos are locked down

Sign-in emails, codes and public forms have hourly limits, links opened in another browser ask first, the session cookie is hidden from scripts, http goes to https, and removed photos open only for admins. The app signs in to Supabase with a private key ([`config-supabase.md`](config-supabase.md#sign-in-key)).

## 2026-12-31 | Lauren (with Opus 5.6) | Admins can't close reports about themselves

An admin isn't notified when their own post or comment is reported, can't see that report, and can't mark it addressed. Nor can they address an incident report they're tagged in, under any question. Another admin has to do it ([`feature-community.md`](feature-community.md#reports)).

## 2026-12-31 | Lauren (with Opus 5.6) | Urgent tasks, and every form in one list

Incident reports, reported posts and co-creation requests are Urgent tasks, read from their own tables, so dealing with one completes it. An admin a report is hidden from sees no sign of it. The Urgent badge can't be turned off. Those pages moved from the menu into Forms ([`feature-admin-console.md`](feature-admin-console.md#tasks)).

## 2026-12-31 | Lauren (with Opus 5.6) | Long words and links can't widen a page

Base rules at the end of `app.css` break any word too long for its line, so pages fit from 320 pixels up. Text beside buttons or photos needs a `basis-` width or a container query, so it wraps under them rather than narrowing to letters. `phone-pages.spec.ts` checks both.

## 2026-12-31 | Lauren (with Opus 5.6) | Each admin chooses their badges

Settings lists the red numbers in the console's menu, each with a checkbox. What waits for someone is on by default; what's only new (feedback forms, content, sessions, users) is off, and clears when its page is opened. A new badge goes in `ADMIN_BADGES` ([`feature-admin-console.md`](feature-admin-console.md#badges)).

## 2026-12-31 | Lauren (with Opus 5.6) | The Members page opens with who's new

A box at the top of Members shows who joined since the member last looked, to encourage browsing people on every visit; all members follow, A to Z by default. The dashboard's New members links lead there ([`feature-profiles.md`](feature-profiles.md#new-members)).

## 2026-12-31 | Lauren (with Opus 5.6) | Sorted lists open the way each person left them

Members, Community Discussions, the console's Users and Liminal's View members open in the order the person last used, on any device, and in their usual order until then. `list_sorts` keeps it. A new sortable list should use `openSort` ([`feature-profiles.md`](feature-profiles.md#remembered-sorting)).

## 2026-12-30 | Lauren (with Opus 5.6) | Tasks can be deleted, and their comments edited or deleted

Anyone who can change a task can delete it, comments included, for everyone on it. It can't be brought back, since the archive doesn't keep tasks. Comments are changed only by whoever wrote them, as in Discussions ([`feature-admin-console.md`](feature-admin-console.md#tasks)).

## 2026-12-30 | Lauren (with Opus 5.6) | Registration swims through a sea cave, above water

Holding one's breath through registration put someone off. Diving in now rises through the water for a couple of seconds and comes up in a cave, where every step stays at the surface. Each next step zooms toward the daylight to the sound of swimming ([`feature-tickets.md`](feature-tickets.md)).

## 2026-12-30 | Lauren (with Opus 5.6) | People register and pay before giving an email

Registration asks for no email until after payment, by the owner's choice, so a mistyped address stops nobody from paying. Until one is verified, a registration belongs to the browser (`guest_registrations`) and its order has no buyer. The profile is no longer part of registering. From 2028, visitors are asked whether they're returning ([`feature-tickets.md`](feature-tickets.md)).

## 2026-12-30 | Lauren (with Opus 5.6) | The dashboard is seven full-width boxes

Members home shows announcements, what's new, what's on now with **RSVP & Join**, ways to help shape Limicon, the after-session forms, Stitchfest and the network map. Updates is now Limicon Announcements, and the Session Harvest form Session Participant Feedback; addresses and code names stay ([`feature-profiles.md`](feature-profiles.md#dashboard)).

## 2026-12-30 | Lauren (with Opus 5.6) | Members apply to Stitchfest, and admins approve them

Stitchfest is the last page in the Members area's menu: the event, an application form and the approved applications. The form is a built-in one under Forms, and a red number beside Forms in the console's menu counts its applications to approve; no other form adds to it ([`feature-stitchfest.md`](feature-stitchfest.md)).

## 2026-12-30 | Lauren (with Opus 5.6) | LIMICON goes on phones as an app, with notifications for everyone

Members and admins can add LIMICON to their Home Screen; it opens the console for admins and the Members area for members. Settings has an Email and a Phone checkbox for each kind of notification. `queueAlert` now queues both ([`feature-phone-app.md`](feature-phone-app.md)).

## 2026-12-28 | Lauren (with Opus 5.6) | Pasted addresses are links, and tags turn blue as they're typed

Web and email addresses in anything people type are links wherever it's shown. A page that shows typed text draws it with `LinkedText` (`components/linked-text.tsx`), or with `MentionText` or `RichText`, which use it. A tag turns blue in the box once it works.

## 2026-12-28 | Lauren (with Opus 5.6) | Registration can be previewed, and its wording edited, in the console

**Registration**, under Website in the console, shows admins every step, drawn by the real pages' components. They edit its wording there and tick which profile questions are required. New registration text goes in `app/lib/registration-wording.ts`, not in a component.

## 2026-12-28 | Lauren (with Opus 5.6) | The event image, teaser and About have uses

A link to the home page shows a card in messaging apps: the teaser, the start of About and the event image (`app/lib/share-preview.ts`). Anyone can share it from **Share Limicon** in the public footer or the Members area. Sessions whose host gave no picture and has no profile picture show the event image, and Limicon's logo only without one.

## 2026-12-23 | Lauren (with Opus 5.6) | Register waits for registration to open

While registration is closed, every link to `/tickets` on the public site is gray and opens a pop-up with the mailing list instead. `components/registration-closed.tsx` catches the clicks for the whole page, so a new Register button needs nothing of its own. Admins and ticket holders still get in.

## 2026-12-23 | Lauren (with Opus 5.6) | A team can be responsible for a task

Tasks and comment tags store the team itself, so whoever joins later has its earlier tasks. Ask whose a task is, or whom a comment tags, with `isResponsible` and `isTagged` in `app/lib/task-people.server.ts`: a team's people have no rows in `admin_task_people`. Tasks also have subjects, which color their rows, and unread comment counts.

## 2026-12-23 | Lauren (with Opus 5.6) | Limicon Events holds every year's event

The console's Limicon page is now a list of events, with viewing (Overview, Guests, Sessions, Revenue), editing and Create new event. The current event is the latest `live` one, not the latest year: a new event waits until an admin makes it live, so creating 2028 doesn't close 2027's Members area. Queries for the current event need `where live`.

## 2026-12-23 | Lauren (with Opus 5.6) | Unfinished registrations and the week before Limicon send emails

Someone who starts registering but doesn't pay is asked 24 hours later if they're interested, someone who stops at the profile step is reminded, and ticket holders are reminded a week before Limicon to complete their profile and check Settings. The reminder goes by the start time in Limicon Events → Event Info. The Automations page has a tab per category.

## 2026-12-23 | Lauren (with Opus 5.6) | The console and Liminal Calendar are tested for accessibility

`e2e/accessibility.spec.ts` opens every kind of admin and Liminal Calendar page. It fails on fields without a name, tables the keyboard can't scroll, words under 4.5:1 in light or dark, and pages wider than a phone. Quiet text there is `opacity-75`, not less. Add a new page's address to its list.

## 2026-12-23 | Lauren (with Opus 5.6) | Bottles and the dive make sounds

On the home page, opening a bottle and diving in to register play soft water sounds without anyone turning sound on, since browsers allow sound that follows a click. The speaker button adds the lake, then silences everything, and is remembered. `components/site-sound.ts` is the one place to play a new sound, so it obeys that choice.

## 2026-12-23 | Lauren (with Opus 5.6) | Sessions have no participant limit or waitlist

Everyone who RSVPs to a session gets a place, on Limicon's schedule and Liminal Calendar alike. The columns for limits and waitlists are gone; `session_rsvps.status` stays, and is always `registered`. Anyone on a waitlist for a session still to come gets a place.

## 2026-12-23 | Lauren (with Opus 5.6) | Insights shows who comes back, where people come from and what needs attention

Registration counts ticket holders who never came in, how soon the rest did and whether they return, plus arrivals, how people say they heard, and tiers. Summary lists warnings past set thresholds. The daily job keeps `returning` and `arrivals`, which can't be recounted once events are deleted.

## 2026-12-23 | Lauren (with Opus 5.6) | Insights shows which sessions people want

Admin → Insights → Sessions compares sessions offered with RSVPs by type, day and time, and counts cancellations and who came. Demand is RSVPs per session, since sessions have no limit on places.

## 2026-12-23 | Lauren (with Opus 5.6) | The home page's lake moves and has sound

Wide screens play a nine-second loop over the lake photo, and a speaker button turns the lake's sound on. The page downloads the video whole before playing it, because Safari only plays linked videos from servers that send files in parts, which Cloudflare's static assets don't; the CSP's `media-src` allows `blob:` for it.

## 2026-12-23 | Lauren (with Opus 5.6) | Insights shows whether people send their forms

Admin → Insights → Forms counts the forms asked for after each session: sent, saved, opened or not opened, and how soon. It never shows answers. Limicon 2027 is the first edition whose use is analyzed, so nothing is compared with an earlier one until 2028.

## 2026-12-23 | Lauren (with Opus 5.6) | Insights shows whether Community is a conversation

Admin → Insights → Community counts who only reads, who takes part, posts nobody answers, and how many people each Update and notification reached. It names nobody and never counts private chats. The daily job keeps who only read and each Update's reach, which can't be worked out once events are deleted.

## 2026-12-22 | Lauren (with Opus 5.6) | Insights opens with a Summary

Admin → Insights → Summary shows active members, ticket holders, sessions, RSVPs and harvests, each against the 7 days before and week by week, and where most people stop. The daily job keeps weekly active members, which can't be worked out once events are deleted. The Overview and Insights share one `WeeklyChart`.

## 2026-12-22 | Lauren (with Opus 5.6) | The console has Insights pages

Admin → Insights shows which features and Members area views people use, phones and computers always apart, and where they stop registering, hosting and attending. It needs the new See insights privilege, which Admins have. `app/lib/insights.ts` holds the counting rules; the daily job keeps each funnel once its events are deleted.

## 2026-12-22 | Lauren (with Opus 5.6) | The app can record how it's used, once switched on

`docs/feature-analytics.md`'s events are built: pages opened, refused forms, failed sign-ins, searches and more, never what anyone writes. Views of the Members area count phones and computers apart, since phones don't offer Immersive. It's off until an admin ticks Record statistics on the Limicon page. Members can opt out in Settings.

## 2026-12-22 | Lauren (with Opus 5.6) | The app has its own Accessibility page

limicon.org's Accessibility page is rebuilt at `/accessibility` and in the Members area, without the Hylo section, with links rechecked and the site's own accessibility features listed. The text is `app/content/accessibility.tsx`; add a feature to its list only once it's checked.

## 2026-12-22 | James (with Opus 5.6) | Stricter sign-in, invitations and roles

People still sign in by emailed link or Google. Supabase also allows passwords, which Limicon never used, and the app now refuses them. Invitations wait until the address is confirmed. On Liminal Calendar, only Admins have admin powers. After pulling, restart the local Supabase and run `npx supabase migration up`. Test accounts need `email_confirmed_at`.

## 2026-12-22 | Lauren (with Opus 5.6) | The Limicon Admin Google calendar works both ways

Events added, changed or deleted there show on Admin → Calendar within a minute or two, and the later change wins. The app reads Google's list of changes every minute and never sends back what it read. Events can also be all day and have a place.

## 2026-12-22 | Lauren (with Opus 5.5) | LIMICON is one fixed logo

LIMICON is now the same everywhere: gold Marcellus capitals, upright and regular weight, from one rule in `app/app.css` (`--wordmark-font`, shared by `.lc-wordmark` and `.mem-wordmark`), whatever an area's fonts or theme. The dock's lettering uses it too. The welcome screen has twinkling stars again.

## 2026-12-22 | James (with Opus 5.6) | More tests, about 40 bugs fixed, and a faster e2e

Growing the suite from 907 to 1,510 tests (line coverage 36% to 81%) exposed about 40 bugs, now fixed, many in permissions, payments, privacy, and email. Only Admins can now edit others' sessions, and participants-only recordings stay hidden from admins who weren't there. On James's machine, `npm test` takes 33 s (was 13), e2e 72 s (was 4.3 min).

## 2026-12-22 | James (with Opus 5.6) | Pages and components are tested without a browser

Selecting in-process route tests (`connectTestApp`, about 10 ms a request) and happy-dom component tests for most page behavior; e2e keeps what needs a browser. A new route fails `npm test` until `app/routes/access.test.ts` says who may open it. `npm run test:coverage` shows gaps.

## 2026-12-22 | Lauren (with Opus 5.6) | Hosts hear about overlapping sessions, and phones get their own dock

The Host a Session form warns when a published session is at the same time, without stopping anyone. Upright screens have their own lake and Dreamy photos; `lakeScene` in `app/lib/dock.ts` holds each lake photo's positions. Profile projects gain a link and skills, interests and projects drag into order.

## 2026-12-22 | Lauren (with Opus 5.6) | Admins choose what their Google Calendar shares

Connecting one's own calendar on Admin → Schedule offers only busy times, chosen at first, or the full calendar, and asks Google for just that permission. With busy times, Google never sends the app what someone's events are.

## 2026-12-21 | James (with Opus 5.6) | Cloudflare's `cf` CLI replaces Wrangler

Selecting `cf`, Cloudflare's new CLI (its Vite plugin no longer works with Wrangler), for builds, deploys and secrets (`npm run secret:put NAME`). Settings move to `cloudflare.config.ts`; only `npm run build:hosted` uses the hosted Supabase. After pulling, run `npm ci`; to keep pictures uploaded locally, move `.wrangler/state` to `.cloudflare/state`.

## 2026-12-19 | Lauren (with Opus 5.5) | The Organizing Team has a calendar

Admin → Schedule holds the team's meetings, repeating ones too. Google invites guests from a Limicon Admin calendar the app makes. Limicon's, Liminal's and one's own calendar can show beside it. Anyone going to two things at once, sessions included, sees "Double booked" in red.

## 2026-12-19 | Lauren (with Opus 5.5) | Discussions alerts phones, with no email

Organizing Team admins can turn on notifications for each phone or computer, sent through the browsers' own push services as soon as something is posted. They need the `PUSH_KEY` Worker secret; iPhones need the site on the Home Screen.

## 2026-12-19 | Lauren (with Opus 5.5) | Discussions is the Organizing Team's, and comments become tasks

Tech Team admins no longer see Discussions, so only the Organizing Team changes who's on it. Make a task turns a post or comment into a task, with its words suggested.

## 2026-12-18 | Lauren (with Opus 5.5) | Admins are on the Organizing Team, the Tech Team or both

A dropdown under the Admin role says which team an admin is on. The inbox's two team groups read their people from them, so adding or removing someone in one place is enough.

## 2026-12-18 | Lauren (with Opus 5.5) | Discussions: the admins' own group in the console

Admin → Discussions replaces the team's Signal chat: posts with their own comments, replies and reactions, a badge for what's new, and Ignore for posts that aren't relevant to someone. Only the Admin role sees it, and it isn't archived, so deleting deletes.

## 2026-12-18 | Lauren (with Opus 5.5) | The console's Settings becomes Limicon; Settings is each admin's own

The event's settings moved to Admin → Limicon (`/admin/limicon`). Settings now holds each person's email notifications, sent as things happen or as scheduled updates at up to ten times a day, and their inbox signature. A new kind of alert joins `ADMIN_ALERTS` in `app/lib/admin-alerts.ts`.

## 2026-12-18 | Lauren (with Opus 5.5) | Inbox groups and an Admin-only subject

The inbox's To box sends to groups by name: Limicon Organizing Team, Limicon Tech Team, and any made in its settings' Groups tab; each person gets their own email. Emails filed under Admin show to every admin and nobody else. The inbox's queries enforce that, so new ones reading `inbox_threads` need `canSee`.

## 2026-12-17 | Lauren (with Opus 5.5) | Automated emails start sending

Ticket, notification, Updates post, host reminder and thank-you, support alert and incident report emails send; the team's carry the form attached. Events queue `email_outbox` rows the every-minute cron sends. No session change emails: Google's invites already tell people. Users flags stopped addresses for resubscribing.

## 2026-12-17 | Lauren (with Opus 5.5) | An AI integration slider replaces the AI on/off

Settings' slider (No integration, Privacy protected, Full integration by default) replaces the AI checkbox and the Filter's Disable AI, listing every AI feature with the left-out ones crossed off. Only Full lets AI read a profile (`profiles.ai_integration`); new AI features join `AI_FEATURES`.

## 2026-12-16 | Lauren (with Opus 5.5) | Inbox becomes Emails, with Campaigns and Automations

The console's Emails has Inbox, Campaigns (an email to a group, from templates, with preview, an are-you-sure count and an unsubscribe footer through Postmark) and Automations (editable wording of the app's automated emails). Postmark's webhook at `/postmark/events` counts deliveries, opens, clicks and unsubscribes.

## 2026-12-16 | Lauren (with Opus 5.5) | Tasks: a to-do list for everyone with a role

Admin → Tasks lists each person's tasks (Open, In progress, Completed; Admins can view all), with New task, responsible people chosen by name, due dates, and comments that tag people. Completing asks for last comments first. Flagging an email in the inbox makes it a task (`admin_tasks.thread_id`).

## 2026-12-16 | Lauren (with Opus 5.5) | Required field on built-in questions; Tag admins hides a report

Admins tick Required field on optional built-in questions of every form, and on Incident Report questions either way (`additions.required`, `form-required.ts`), checked only to submit or publish. The Incident Report's new Tag admins question suggests current admins and hides the report from every one tagged.

## 2026-12-16 | Lauren (with Opus 5.5) | The team inbox sends formatted email and suggests recipients

New emails and replies use the formatting editor and go out as HTML with a plain-text part (`email-html.ts`); the document is kept in `body_rich` beside the words in `body`. The To box suggests active members and mailing list addresses as a name or address is typed.

## 2026-12-16 | Lauren (with Opus 5.5) | Admins delete built-in form sections; the Incident Report is one list

Built-in sections whose heading members see have Delete section (`additions.deletedSections`, `memberHeading`): the heading goes, the questions stay. The Incident Report has no section headings (`untitled`). Deleted questions can't be brought back in the editor.

## 2026-12-16 | Lauren (with Opus 5.5) | Admins delete Incident Report questions

In Admin → Forms, any Incident Report question but "What happened?" can be deleted (and brought back), with its hints and choices (`deletable` in `form-wording.ts`). Deleted keys share `additions.hidden` with hidden questions. Its required columns on `incident_reports` now allow null; earlier reports keep their answers.

## 2026-12-16 | Lauren (with Opus 5.5) | Members choose Simple, Dreamy or Immersive

The Members area takes the mockup's design: a dusk sky with glass panels (Simple), Lauren's day or night photo by the member's own sun (Dreamy), or doorways with a photo per page (Immersive, not on phones). The choice and the home dashboard's widget order are saved on the profile, so they follow the member.

## 2026-12-16 | Lauren (with Opus 5.5) | The home page is a lake with an underwater cave

The dock scene uses Lauren's lake photo (`home.jpg`): its own sign carries the welcome, the light shows the photo at full colour, and the knot in the cave dives in. Registration swims through her cave photo and comes up at the cave's exit. Pictures are dimmed in code (`tintPixels`), since some browsers ignore the canvas `filter`.

## 2026-12-15 | Lauren (with Opus 5.5) | The admin console has a team inbox

Admin → Inbox (`inbox` privilege) keeps team@ mail like Gmail: contact form messages land there too. Replying or Assign to me owns an email (a subject's lone watcher owns it on arrival); owned email shows only to its people; status is shared. Replies come back through Postmark's inbound webhook (`/postmark/inbound`), which needs `POSTMARK_INBOUND_ADDRESS` and `POSTMARK_INBOUND_SECRET`.

## 2026-12-15 | Lauren (with Opus 5.5) | Members choose whether AI reads their profile; My matches

Settings' "Include me in AI matching and AI search" (`profiles.ai_matching`, on by default) keeps a member out of everything that sends profiles to AI; any new AI feature must check it. All members' Filter has an exact-words, no-AI box, and View my matches ranks pgvector similarity of Workers AI embeddings (`WORKERS_AI_TOKEN`).

## 2026-12-15 | Lauren (with Opus 5.5) | The website editor edits pages in place

The editor draws the page with the visitors' own code (`SiteSections` `editing`, `DockScene` `editing`), words change where they sit (`edit-in-place.tsx`), and its controls float over the page, so nothing moves. Existing pages are edited only on the page. The theme adds text styles and button styles.

## 2026-12-15 | Lauren (with Opus 5.5) | Admins read every form's answers under Forms → Submissions

Host feedback, harvests and session content now have admin pages (FRM-5, admins only), reached from Forms → Submissions with the Incident Report and the forms admins made. `formAnswers` in `app/lib/feedback-answers.ts` words them for both admins and the member who sent them. LIMICON shares one glass lettering, `.lc-wordmark`.

## 2026-12-15 | Lauren (with Opus 5.5) | Phones get their own dock photo and a Menu button

Phones held upright get a tall dock photo (`TALL_VIEW` in `app/lib/dock.ts`, chosen by `dockView`); a photo's bottles, LIMICON and glow live in its view, so a new photo needs its own. Below 1024 pixels the public menu folds into a Menu button. The footer is white on see-through black in the dock's fonts.

## 2026-12-15 | Lauren (with Opus 5.5) | Hosting and the Schedule close by themselves when Limicon ends

Once the event's end time in Settings passes, members can't start sessions even with the Host a Session switch on, and Schedule and Host a session are grayed out; the Members home page points to Liminal Calendar for year-round events. Community, Content and chats stay open. Admins keep both. Check `membership().ended`.

## 2026-12-14 | Lauren (with Opus 5.5) | Tickets are paid through Transdisciplinary Leadership Review's Stripe account

By the team's choice Limicon has no Stripe account of its own, so the payment step and thank-you page tell buyers that name will show on Stripe's page and receipt. Ticket holders who open the tickets page are told they already have one; a payment made anyway asks them to email for a refund.

## 2026-12-14 | Lauren (with Opus 5.5) | Participants-only recordings go to the people who came

Members now join online sessions through the app's Join link, on the session page and in invites, which records them before opening the meeting; hosts tick off anyone it missed. Participants-only recordings open for them, not every RSVP, and not for admins who didn't come. In person, an RSVP still counts. Upcoming invites get the Join link once.

## 2026-12-14 | Lauren (with Opus 5.5) | The public site opens on the dock at night

The front page is now the mockup's night dock (sign, bottles, star light) and About and the FAQ sit on paper scrolls over the same night, with a white menu; admins edit them in the website builder with two new section kinds, Dock at night and Steps. The old front page is in the Archive.

## 2026-12-14 | Lauren (with Opus 5.5) | The mailing list lives in the app

Between Limicons the home page has a Join the Mailing List box (PUB-3) for visitors without a ticket, and the console a Mailing list page to search, add, remove and download addresses. Postmark keeps no lists, so `contacts` holds them. Newsletters go to ticket holders only, never to this list.

## 2026-12-14 | Lauren (with Opus 5.5) | A footer with a site map and a contact form

Every public page ends with a footer: limicon.org's contact lines, a site map in columns, and a Contact the Organizing Team pop-up that emails team@ through Postmark as "Contact Form: <subject>", pointing tensions to the Incident Report form. It's the app's first own email, and needs the `POSTMARK_SERVER_TOKEN` Worker secret.

## 2026-12-14 | Lauren (with Opus 5.5) | The admin console is amber gold with teal blue highlights

The console no longer follows the site theme's colors: it's always the Members area's Simple design (sky, drifting lights, glass menu) with its colors turned around: amber gold where members see teal and blue, teal blue where they see gold, so admins can tell at a glance which side they're on (`app/lib/admin-theme.ts`). It still uses the theme's fonts.

## 2026-12-14 | Lauren (with Opus 5.5) | Wix-style website editing and a site-wide theme

Pages can have free-layout sections: text boxes, images, buttons and shapes dragged anywhere, with snapping, per-device layouts for tablets and phones, effects and photo or gradient backgrounds. The editor undoes, autosaves drafts and publishes. A Theme panel recolors and refonts the whole site through color tokens. Details: `docs/feature-admin-console.md`.

## 2026-12-11 | Lauren (with Opus 5.5) | Sessions have session types, no themes

Sessions no longer have a theme: the Host a Session form, schedule, session pages, Content page and admin list drop it, and `sessions.theme` is gone. Publishing on Limicon now needs a session type besides In-Person, since that is how the app tells Limicon's sessions from Liminal Calendar's events (`isLimiconSession`).

## 2026-12-11 | Lauren (with Opus 5.5) | Content search, and the playlist: newest first with watch progress

The Content page's playlist lists recordings by when hosts added them, newest first, with YouTube-style rows: the session's picture (its photo, else its host's profile picture), and the member's own progress, shown as Play, Resume or a grayed-out Start over. Progress is saved per member in `content_progress`, so it follows them between devices; it isn't archived, since it's rewritten every few seconds. Recording files carry their `addedAt` in `session_content.recording_files`, and a link's is in `recording_link_added_at`. The page also gained a search bar (title and host names) and the schedule's Theme and Session type filters.

## 2026-12-11 | Lauren (with Opus 5.5) | Content page and Submit your session content

Hosts share files and Zoom recordings after each session with a third after-session form, and members find them on `/members/content` with a playlist. Uploads go to R2 in 10 MB parts, so recordings up to 5 GB fit. A "Session participants only" recording opens only for its hosts, registered RSVPs and admins; others get a pop-up, and no waitlisted member is moved up once a session ends. Details: `docs/feature-content.md`.

## 2026-12-09 | James (with Opus 5.5) | Handling old code after new deploys

After a deploy, open tabs keep their old code but send loaders and actions to the new Worker. Never give a form field, `intent` or loader field a new meaning: use a new name, and reject input you don't recognize. Stale tabs now show a new-version banner and load their next page whole.

## 2026-12-09 | Lauren (with Opus 5.5) | Liminal hosts add events again

Hosts need to add events between Limicons, so Liminal Calendar's Add an event is back (`/liminal/host/new`, `createLiminalEvent`). Added events have no edition, theme or session types, so they stay on Liminal only. Events from Limicon with "continue beyond Limicon" ticked still show on both and are edited the same way.

## 2026-12-09 | Lauren (with Opus 5.5) | Email choices for Updates, newsletters and tracking

Each Updates post chooses its email: by members' settings (Updates stream), or to all members regardless (Account and sessions stream, for notices everyone needs). Newsletters are emailed from team@limicon.org. The app tracks opens and clicks on every email it sends; Supabase's sign-in links stay untracked. Details: `docs/config-postmark.md`.

## 2026-12-08 | Lauren (with Opus 5.5) | Sign-in email goes through Postmark

Postmark's account is approved and limicon.org verified, and Supabase sends sign-in links through the Sign-in stream's SMTP, so email sign-in works for any address. The app's own email (notifications, Updates, newsletters) still needs its sending code, and the bulk API needs Postmark support to enable it. Details: `docs/config-postmark.md`.

## 2026-12-09 | Lauren (with Opus 5.5) | One-click sign-in to Liminal Calendar uses Supabase's secret key

Browsers keep sign-ins apart per address, so on liminalcalendar.com "Continue with your Limicon account" hands a Limicon sign-in over with a one-time code (`app/lib/liminal-handoff.ts`). Making a session without an email needs Supabase's secret key (`SUPABASE_SECRET_KEY`), which can act as any account; only `signInAs` uses it, after the code checks out. Lauren approved adding it.

## 2026-12-09 | Lauren (with Opus 5.5) | Liminal Calendar edits Limicon's sessions, and doesn't create its own

Events on Liminal begin at Limicon. Hosts edit them on Liminal between Limicons, and since it's the same session row, the edit shows on Limicon's schedule; Limicon's own fields stay as saved (`mergeLiminalEdit`). An edit can carry to a series' later dates (`applyToSeriesDates`). Erik's View members chart at `/liminal/members` replaces Manage hosts.

## 2026-12-08 | Lauren (with Opus 5.5) | Liminal Calendar's site runs under /liminal

Liminal Calendar's pages are routes under `/liminal` with their own layout (`app/routes/liminal/`), and its rules are in `app/lib/liminal.ts`. When liminalcalendar.com points at the Worker, `workers/app.ts` sends that domain's home page to `/liminal` and Limicon's pages to Limicon's address, so no route needs to know which domain it's on. Events created there have no edition, theme or session types, and never join Limicon's schedule; publishing needs a theme and types only for sessions with an edition. `LIMINAL_URL` is Liminal's home page address.

## 2026-12-08 | Lauren (with Opus 5.5) | Liminal Calendar is planned, starting with year-round sessions

liminalcalendar.com will run on this app, with shared accounts (`docs/feature-liminal-calendar.md`). "This event will continue beyond Limicon" sets `sessions.year_round` on the whole series and shows "Offered Year Round". Publishing a Limicon session makes its hosts Liminal hosts (`profiles.liminal_role`), a role apart from Limicon's.

## 2026-12-07 | Lauren (with Opus 5.5) | Admins can hide a whole form from members

Each form's editor has Show and Hide (`member_forms.shown`, `custom_forms.shown`). Shown forms appear on Home when they apply, as before; a hidden one appears nowhere and its address sends members to Home. Serve a form through `getShownForm`. Host a Session can't be hidden. New Add New Form forms start hidden. Details: `docs/feature-admin-console.md`.

## 2026-12-07 | Lauren (with Opus 5.5) | Incident reports can tag people and be hidden from them

The Incident Report's names answers take `@` tags, which notify nobody. A reporter can tick a box to hide the report from everyone they tagged (`incident_reports.hidden_from`). Anything that shows reports to an admin, the bell and Archive included, must leave out the ones hidden from them. Details: `docs/feature-incident-reports.md`.

## 2026-12-07 | Lauren (with Opus 5.5) | Admins edit the members' forms from a Forms page

Admin → Forms lets admins reword, hide optional questions, and add questions and sections that show after chosen answers. Built-in questions stay in code; added answers keep their wording in `added_answers`. A new built-in question needs its text in `app/lib/form-wording.ts` (`optional` if hideable). Details: `docs/feature-admin-console.md`.

## 2026-12-07 | Lauren (with Opus 5.5) | The calendar switch now opens the Host a Session form

`editions.calendar_open` is now `host_form_open`, labelled "Turn Host a Session form on". The schedule is always visible; the switch only lets members start new sessions, and admins always can. Check `membership().canHost` before showing or serving the form. Details: `docs/feature-sessions.md`.

## 2026-12-02 | James (with Opus 5.5) | Security fixes wait out the 3-day quarantine

Keeping the 3-day quarantine for security fixes (Dependabot's security PRs skip it): those PRs are off. A weekly `npm audit fix` PR clears in-range advisories on Tuesdays, and critical runtime alerts still get a Dependabot PR at once. The weekly PR's CI waits for **Approve workflows to run**.

## 2026-12-01 | Lauren (with Opus 5.5) | Emoji reactions, pictures in comments and chats, and group chats

Community and Updates likes are now emoji reactions, on comments and chat messages too. Chat pictures are private: never use `/media/` for them. Groups are `chats` rows with a name, and people added see only later messages. As with all chats, admins can't read them. Details: `docs/feature-community.md`.

## 2026-12-01 | Lauren (with Opus 5.5) | Registration goes step by step, from email to a welcome tour

`/tickets` goes email, details and ticket, questions, payment, then the profile and a tour. `registrations` keeps each person's place (`nextStep`). Agreements are made again each edition. Comp holders do every step but choosing a ticket and paying, before the Members area opens. Update `TOUR_STOPS` when it changes. See `docs/feature-tickets.md`.

## 2026-12-01 | Lauren (with Opus 5.5) | Updates templates are saved, updated and deleted in the app

Templates moved from code to `update_templates`. Anyone who can post saves templates and updates their own; admins update and delete any. The Archive keeps every version and deleted templates, and admins can bring either back. Details: `docs/feature-updates.md`.


## 2026-11-30 | Lauren (with Opus 5.5) | Coupon codes, and one open Stripe page per buyer

Admins add coupon codes in Settings, in $ or % off with an optional limit, and buyers apply one at `/tickets`. Checkout holds a limited use for 35 minutes. Starting checkout again first closes the buyer's earlier Stripe page (`closeEarlierCheckout`). `docs/feature-tickets.md` covers the rules.

## 2026-11-30 | Lauren (with Opus 5.5) | Members deactivate their own accounts, and nothing is deleted

Settings has "Deactivate my account", not "Delete", because the team keeps all of the account's data and only admins can reactivate it. Any deactivation also removes their roles, takes sessions they host off the calendar and cancels their RSVPs, except for ended sessions (`deactivateAccount`). Never delete an account in Supabase: most of their rows go too.

## 2026-11-30 | Lauren (with Opus 5.5) | Buttons that ask first wait for the page to load

Submit buttons that ask "are you sure" use `ConfirmButton` (`app/components/confirm-button.tsx`). It stays off until React takes over the page, since an earlier click would skip the question. Use it for any new one. A `type="button"` that only changes the form can call `confirm()` itself.

## 2026-11-30 | Lauren (with Opus 5.5) | Members send incident reports

The Incident Report form shows the Code of Conduct. Its types of incident are in `app/lib/incidents.ts` and don't change when the policy is edited. Reports stay in `incident_reports`; every admin can read each one at /admin/incidents, including one about them, and the form says so. Notifications hold none of the answers.

## 2026-11-30 | Lauren (with Opus 5.5) | Private chats, notification pop-ups and formatted Community posts

Chats are one to one, readable only by the two members (never admins, and not in `change_log`), and messages can't be edited or deleted. The bell opens a pop-up; `/members/notifications` is gone. Posts and comments keep plain text in `body` and formatting in `body_doc`. Posts sort by latest comment.

## 2026-11-30 | Lauren (with Opus 5.5) | Members report posts and comments under the Code of Conduct

Reports notify every admin and stay in `community_reports`, with the text, a post's photo and names copied in. Admins record how each was addressed at /admin/reports, and the first to do so is the one recorded.

## 2026-11-30 | Lauren (with Opus 5.5) | Admins can add policies

**Add New Policy** on the console's Policies page publishes a policy at `/policies/<address>` as soon as it's saved, with no draft step, and links it in the site map. Registrants still agree only to the Privacy Policy and Code of Conduct. The console can't rename or delete a policy yet.

## 2026-11-30 | Lauren (with Opus 5.5) | Feedback forms save drafts, list submitted forms, and both take voice notes

Host Feedback and Harvest share one layout: forms to complete, then submitted forms with View and Edit. Drafts keep the badge on and live in `feedback_drafts`, left out of the Archive because only their author may see them. Both forms must say how answers are used once the team decides (`docs/todo-lauren.md`).

## 2026-11-30 | Lauren (with Opus 5.5) | The Archive keeps what members edit and delete

Members' edited and deleted posts, comments, feedback, harvests, answers and profile details stay in the admins' Archive, in full and read-only. Sent voice notes stay in storage. Add triggers for any new table of members' writing. Tests that insert an edition use a year of their own: `editions.year` is unique, so test files sharing one wait on each other.

## 2026-11-30 | Lauren (with Opus 5.5) | Meeting links need an RSVP; hosts see and email their RSVPs

Session pages send the meeting link only to members with a place and hosts; from 15 minutes before the start, RSVP and Join does both. Hosts can view RSVPs and email everyone going in BCC, which shows hosts their addresses. Published sessions can't be edited by hosts once ended. The form has no participant limit, and existing limits stay.

## 2026-11-30 | Lauren (with Opus 5.5) | Member matching uses Claude Haiku 5.5

Every search sends all listed profiles, so member matching uses the low-cost model, with no limit on how often members search. It can't fall back to another model, so a declined search matches words instead. Prompts over 100,000 tokens cost five times the rate.

## 2026-11-28 | James (with Opus 5.5) | Auto-deploy: every push to main that passes CI goes live

Once the test jobs pass, CI applies the push's new migrations to the hosted database, then deploys the Worker, so schema and code change together. Merging a migration is now a production write. Deploy by hand only when CI can't.

## 2026-11-28 | Lauren (with Opus 5.5) | Ticket checkout through Stripe

Members pick a tier on /tickets; the app records a pending order at the tier's price and sends only that total to Stripe Checkout. The return page and the signed webhook at /stripe/webhook each complete the order once. Needs `STRIPE_SECRET_KEY` and `STRIPE_WEBHOOK_SECRET` (test mode first).

## 2026-11-28 | Lauren (with Opus 5.5) | Users merges Orders and Guests; every change archived; form posts run in a transaction

Users now holds orders and ticket holders, with active member and alumni filters and a per-column CSV. `change_log` keeps every change to managed tables, with who and when; the Archive page restores deleted items. Each signed-in form post runs in one transaction tagged with its sender: `db().begin` there is a savepoint.

## 2026-11-28 | Lauren (with Opus 5.5) | Sign-in lands on registration or the Members area

The public site has no account page or "Your account" button: members edit their name and picture on Edit profile and the rest in Settings. After signing in, members go to `/members` and everyone else to `/tickets` (`landingPath` in `app/lib/membership.ts`). Browser tests wait for `html[data-hydrated]` before clicking JavaScript controls.

## 2026-11-28 | Lauren (with Opus 5.5) | AI member matching on All members; comment edit history

All members drops its keyword list for one search bar: members describe who they want and Claude ranks listed members' profiles with a percentage and a reason. Needs the `ANTHROPIC_API_KEY` Worker secret; without it, word search. Community comments keep each earlier version, dated, in `community_comment_versions`.

## 2026-11-28 | Lauren (with Opus 5.5) | Schedule colored by session type, and remembers each member's layout

The schedule colors sessions by type instead of theme; theme stays a filter. Search and filters start closed, and switching layout or schedule clears them. `profiles.schedule_layout` keeps each member's last layout as their default, counted on the admin Overview. Monthly pop-ups open above dates near the window's bottom.

## 2026-11-28 | Lauren (with Opus 5.5) | Co-creation flag removed; taking a session off uninvites

The session form drops "This is a co-creation meeting", with its badge, filters and the `sessions.is_cocreation_meeting` column. Session type, participant experience and repeat are drop-downs. "Take off the calendar" warns first, then removes the RSVPs, so Google emails those with invites (not the waitlist) and a re-publish doesn't re-invite them.

## 2026-11-25 | James (with Opus 5.5) | Local Supabase ports moved up by 50

The local Supabase now runs on 54370–54379 (API 54371, database 54372), to avoid conflicting with defaults. After pulling, run `npm run db:stop` then `npm run db:start`, and set `SUPABASE_URL` in `.dev.vars` to `http://127.0.0.1:54371`.

## 2026-11-25 | James (with Opus 5.5) | Sign-in links work in any browser and survive mail scanners

Emailed sign-in links carry a token hash that `/auth/callback` verifies only when its page posts it back, so a mail scanner opening the link no longer uses it up (`otp_expired`), and a link opened on another device works. The email's template is `supabase/templates/sign-in.html`; hosted Supabase's copy is pasted in by hand.

## 2026-11-25 | James (with Opus 5.5) | Pages send a content security policy

Every response carries security headers, and pages a CSP that runs only the app's own scripts, blocks framing by other sites, and limits where forms post. A new outside script, frame, font or form target needs its address added in `app/lib/security-headers.ts`. `npm run dev` leaves the CSP off; the e2e suite tests with it.

## 2026-11-25 | James (with Opus 5.5) | Email goes through Postmark

Selecting Postmark (strongest deliverability record) for all the app's email: sign-in links through Supabase's SMTP, ticket and session email, notifications, Updates posts, and newsletters, each in its own stream. $15/mo for 10k, $1.80/k overage.

## 2026-11-22 | Lauren (with Opus 5.5) | Admins mark co-creation meetings on the session form

At the top of the editor's About section, admins tick "This is a co-creation meeting", which sets `sessions.is_cocreation_meeting` and starts the title with "Co-Creation Meeting" (a topic can follow a colon). Only admins can change it. Themes stay as they were; the schedule shows a badge and an "Only co-creation meetings" filter.

## 2026-11-22 | Lauren (with Opus 5.5) | Sessions sync to team@'s Google Calendar, with invites on RSVP

Published sessions go onto a public Limicon Schedule calendar in team@limicon.org's Google account, which members subscribe to from the schedule's Subscribe to the Limicon calendar button. RSVPing, hosting or co-hosting sends a Google invite that follows changes. Database triggers queue syncs; a Cron Trigger retries.

## 2026-11-21 | Lauren (with Opus 5.5) | Session Host Feedback and Session Harvest forms, with voice notes

From last year's Google Forms: when a session ends, hosts owe Host Feedback and registered members a Harvest, shown on Members home with a "New Form" badge; answers stay editable. Any member can harvest any ended session, with an optional voice note. To do: alerting the team to reported tensions, an admin view, and emailing the forms.

## 2026-11-20 | Lauren (with Opus 5.5) | Hosts find their drafts on the Hosting schedule

Hosting shows a Drafts section when the member has unpublished sessions, each with Edit and Publish to Calendar. Publishing there runs the editor's publish checks on the saved draft (`publishDraft`); a draft missing something stays a draft and lists what to add.

## 2026-11-20 | Lauren (with Opus 5.5) | Every remove or delete asks first

Each button that removes, deletes, cancels or unpublishes something, from a photo or keyword to a session or account, now opens an "are you sure" box before it acts. New removal buttons should do the same.

## 2026-11-20 | Lauren (with Opus 5.5) | Members and admin pages share one content width

The Members and admin layouts set the width (`max-w-5xl`), so every page's right edge lines up. Don't give a page or its main blocks a narrower width; short text can keep `max-w-[68ch]`. A console page that must run edge to edge, like the website page editor, exports `handle = { fullWidth: true }`.

## 2026-11-20 | Lauren (with Opus 5.5) | Repeating sessions can have their own titles, and show as recurring

Unchecking "All sessions have the same title and description" gives each further date its own title and description boxes, for a series in parts. Schedule cards and session pages mark repeating sessions "Recurring session", without part numbers, so nobody thinks they must have attended earlier dates. A saved session's Save button grays out until something changes.

## 2026-11-20 | Lauren (with Opus 5.5) | Members place their photo in a square before it uploads

Session photos and profile pictures open a cropper first: zoom, drag or arrow keys inside a dotted square (a circle for profile pictures), or Fit the whole photo on Limicon's teal. The browser uploads an 800 × 800 JPEG, so photos of any size or shape work. Forms wait to save until an upload finishes.

## 2026-11-20 | Lauren (with Opus 5.5) | Updates comments get replies, "(admin)", and members choose email notifications

As on Facebook, a comment notifies the post's author and a reply only the person answered, in Updates and Community; Updates replies start with "@Name". Admin role holders show "(admin)" on comments. Settings asks whether to email notifications and which: new Updates posts on by default, the rest off. Sending waits on an email service.

## 2026-11-20 | Lauren (with Opus 5.5) | Community has @mentions, replies and a notifications bell

Members @mention each other in Community posts and comments, with name suggestions, and reply to comments one level deep, starting with "@Name". Only admins may tag @everyone. A bell beside the picture menu counts notifications for mentions, replies and comments on one's posts; `notifications` holds them.

## 2026-11-20 | Lauren (with Opus 5.5) | Community is a group feed, and members have profiles

Community is now Limicon's group: any member posts, likes and comments, with search. View all members lists everyone A to Z, searchable by name or keyword, and opens profiles with links, skills, interests, projects and recent activity. A picture menu, top right, opens View Profile, Edit Profile and Settings.

## 2026-11-20 | Lauren (with Opus 5.5) | Sessions have photos, and members profile pictures

Hosts can add a photo in the session editor, and members a profile picture on the account page; the schedule list and session pages show the photo, else the creating host's picture, else the logo. Members upload through `/upload/photo`, images only up to 5 MB, while `/admin/upload` stays admins'.

## 2026-11-20 | Lauren (with Opus 5.5) | An order is one ticket, for the buyer

Everyone needs their own account, so `orders` has no quantity and a unique index allows one paid or comp order per person per edition. Unfinished checkouts can repeat, and a refund frees the person to buy again. The admin Orders and Overview pages no longer show a quantity.

## 2026-11-20 | Lauren (with Opus 5.5) | The schedule has 3 Day and Monthly views

Tabs on Members > Schedule switch between List, 3 Day and Monthly (CAL-1), kept in the URL as `?layout=` and `?date=` because `?view=` already picks Limicon, My Schedule or Hosting. The calendar layouts show every session in their days, past ones too, and open on the event's first day while it's ahead.

---

## 2026-11-20 | Lauren (with Opus 5.5) | Removing someone from a role needs a reason

Taking a role away, from the role checkboxes or the Team page's Remove, opens a dialog that asks why; the server refuses a removal without one. Each removal is kept in `admin_role_removals` and shown to admins as Role history on the person's page and Recent removals on the Team page.

---

## 2026-11-19 | Lauren (with Opus 5.5) | Sessions repeat as separate dates, and hosts are always going

A new session can repeat weekly, every two weeks or on chosen dates: each date is its own session, linked by `sessions.series_id`, with its own RSVPs, keeping its clock time across daylight saving. Co-hosts are registered members picked as tags. Hosts and co-hosts count as going without RSVPing and take no places.

## 2026-11-19 | Lauren (with Opus 5.5) | Members read, like and comment on Updates

The Updates page is a blog: roles with `updates` add posts (from scratch or a template), every member likes and comments, and comment edits are kept with before and after text, shown to posters until marked seen. Only admins delete posts. `docs/feature-updates.md` covers it.

---

## 2026-11-19 | Lauren (with Opus 5.5) | Access comes from roles, which add up

People hold roles from `admin_roles`, several at once; their privileges (`app/lib/admin-roles.ts`) add up and decide which console pages they open, checked by `requirePrivilege`. All admins hold the built-in Admin role, and can't remove it from anyone else. Bookkeeper sees orders and money.

---

## 2026-11-19 | Lauren (with Opus 5.5) | Admins build the website's pages from sections

Public pages, the home page included, are `site_pages` rows built from sections (text, images, columns, buttons, the event). Admins edit them on the page itself (`?edit=1`) or in the console's Website tab, add pages, and order the menu. `docs/feature-admin-console.md` covers it.

---

## 2026-11-19 | Lauren (with Opus 5.5) | Admins edit the event, registration form and policies

The console adds Orders, Guests and Policies, edits the event's name, dates, image and About, and edits the registration form's fields. Rich text is TipTap JSON, cleaned on save; uploads go to the R2 bucket `limicon-media`, which must exist before the next deploy (`config-cloudflare.md`).

---

## 2026-11-18 | Lauren (with Opus 5.5) | The Privacy Policy and Code of Conduct are public pages

`/privacy` and `/conduct` carry the 5 February 2026 texts, linked from a site map at the foot of every public page and from the registration checkboxes. They stand in until the Organizing Team revises both for 2027; the text lives in `app/content/policies.tsx`.

---

## 2026-11-18 | Lauren (with Opus 5.5) | Admins manage users, sessions and the FAQ

The console adds Users (search, filters, roles, deactivation, private notes, CSV), editing any session in place, an FAQ that admins write for the public `/faq` page, and Settings (renamed from Edition) with any number of member links. Deactivated accounts lose the Members area and console.

---

## 2026-11-18 | Lauren (with Opus 5.5) | Members RSVP, with My Schedule

One click RSVPs or cancels, with capacity and a waitlist that promotes the earliest in line. The schedule toggles between the Limicon Schedule and My Schedule. Reminders will come from members' own calendars, so Limicon sends none (CAL-6). Deleting a session with RSVPs unpublishes it instead.

---

## 2026-11-18 | Lauren (with Opus 5.5) | The admin console opens at /admin

Admins get Overview (analytics), Edition (dates, switches, links, ticket tiers), Sessions, Tickets (comp tickets, CSV) and Team (add or remove admins by email). Any admin permission opens it; changing the team needs `full`. `docs/feature-admin-console.md` covers it.

---

## 2026-11-18 | Lauren (with Opus 5.5) | Members see the schedule in their own time zone

Members > Schedule lists published sessions by day, color-coded by theme, searchable by title, host and description, with session pages. Times show in the zone a member picks (saved on their profile) or their browser's. Open pages check every 10 seconds and refresh when the calendar changes (CAL-4).

---

## 2026-11-18 | Lauren (with Opus 5.5) | Registration questions come before the ticket

`/tickets` asks the REG-2 questions, including eight optional reflection questions, and saves them before payment. Answers belong to the profile and edition, one row per question key from `app/lib/registration-form.ts`; agreements keep the time first agreed. Tier choice and Stripe come next.

---

## 2026-11-17 | Lauren (with Opus 5.5) | Members can host sessions

Members accept the host guidelines once per edition, then draft, publish, edit and delete sessions. The form follows limicon.org's: start time plus length, several session types, participant experience flags, and a recording question. The PRD's session form table records the changes; `app/lib/zoned-time.ts` converts times.

---

## 2026-11-17 | Lauren (with Opus 5.5) | Admins can be invited by email

An `admin_invitations` row grants admin permissions to an address before it has an account; the first sign-in turns it into `admin_permissions` rows. The Organizing Team holds `full` for now. `docs/config-supabase.md` covers inviting an admin. Addresses live only in the database, never in the repo.

---

## 2026-11-17 | Lauren (with Opus 5.5) | The test site is shared by link

Cloudflare Access is off, so anyone with limicon-app.limicon.workers.dev can open it, and Google sign-in is published for any Google account. Pages send `noindex` while `SEARCH_INDEXING` is `off`, keeping the site out of search results until limicon.org points here.

---

## 2026-11-17 | Lauren (with Opus 5.5) | The Members area is its own site, open to ticket holders

Routes split into `routes/public/` (a typical site whose menu has one Members link) and `routes/members/` (its own layout and menu). A ticket for the current edition, or any admin permission, opens it; everyone else gets a pop-up explaining a ticket is needed. Only the root middleware reads the Worker's environment.

---

## 2026-11-16 | James (with Opus 5.5) | Docs-only changes skip the checks

A change that touches only `docs/` and the root `AGENTS.md`, `CLAUDE.md` and `README.md` skips CI's typecheck, tests, build and e2e jobs, which still show green, and skips the checks before a commit. `scripts/is-docs-only.mjs` makes the call; anything it can't decide runs everything.

---

## 2026-11-14 | James (with Opus 5.5) | Playwright runs the e2e tests

`npm run test:e2e` builds the app and runs the Playwright specs in `e2e/` in Chromium against the built Worker under `vite preview`, with the local Supabase, which it starts and stops if it isn't already running. Sign-in tests read the email link from Mailpit. CI runs the suite in its own job. Run `npx playwright install chromium` once before the first local run.

---

## 2026-11-13 | James (with Opus 5.5) | Node 26, and installs refuse unapproved install scripts

`.nvmrc` pins Node 26, and CI follows it. `.npmrc` skips package versions under 3 days old, and fails an install when a dependency has install scripts that `package.json` `allowScripts` doesn't cover; record a decision with `npm install-scripts approve|deny <pkg>`.

---

## 2026-11-12 | Lauren (with Opus 5.5) | The app is live behind Cloudflare Access

limicon-app runs at limicon-app.limicon.workers.dev, open only to Limicon Cloudflare account members. Hyperdrive reaches the hosted Supabase through its session pooler; the direct connection failed. `docs/config-cloudflare.md` covers deploying, and `docs/config-supabase.md` changing the hosted database.

---

## 2026-11-12 | Lauren (with Opus 5.5) | The app runs locally, with email sign-in

The React Router 8 app, local Supabase, first tables and email sign-in are in. `docs/process-local-development.md` covers running it. CI typechecks, tests (including that every table blocks Data API reads) and builds on each push. Google sign-in waits for an OAuth client.

---

## 2026-11-12 | Lauren (with Opus 5.5) | React Router 8, with Supabase through Hyperdrive

The app is React Router 8 on Cloudflare Workers, placed in `aws:us-east-1` next to Supabase. Server code reaches Postgres through Hyperdrive and checks permissions itself; RLS stays on with no policies. PRD open questions 12 and 13 cover live calendar updates and the Hyperdrive connection.

---

## 2026-11-11 | James (with Opus 5.5) | Agents follow a commit process

Agents commit by `docs/process-commit.md`: they commit on their own, then show you the commit. Ask for changes, or type `y` to push. Agents also write devjournal entries themselves, only for changes that affect how teammates work.

---

## 2026-11-07 | James (with Opus 5.5) | Devjournal created

This file now records significant code changes and architectural decisions for the team.

---

## 2026-11-06 | James | limicon-app is public

The repo went public with the team's agreement. The org security configuration `limicon-org-config-1` is applied to it: Dependabot alerts and security updates, CodeQL, and private vulnerability reporting.
