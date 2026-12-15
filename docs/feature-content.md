# Content

The Members area's Content page, at `/members/content`, gathers what hosts share after their sessions: recordings, slides, notes and other files. Hosts share them with the **Submit your session content** form.

Sessions run on Zoom for now. Hosts record in Zoom and share either the recording's link (Zoom's cloud recording) or the files Zoom saves: the video, the audio and the transcript.

## Submit your session content

Hosts and co-hosts get this form the same way they get Session Host Feedback (`docs/feature-sessions.md` → Feedback after a session): once a session they host has ended, a **Submit your session content** box appears on their Members Home, with a red "New Form" count of the forms still to fill in. It opens `/members/feedback/content`, the same list as the other two forms: forms to complete, drafts, and submitted forms with **View** and **Edit**. Each host fills it in separately; the Content page shows everything every host of the session shared.

The questions:

1. **Files.** Articles, notes, slideshow presentations or other files: up to 10, added one at a time. Each uploads as soon as it's chosen.
2. **Recording.** "If you recorded your session, do you have a link or a file to share?" Its hint says that on a session set to "Session participants only", only the hosts and the people who came can open the recording, and on such a session it adds that this one is. Hosts share as usual; the app keeps the recording to those people (below). Ticking **Link** opens a box for the address (https:// is added if it's left off). Ticking **File** opens up to 5 uploads. Each recording file has a picker for what it is (Video, Audio, Transcript or Something else), guessed from its name: `.mp4` is Video, `.m4a` Audio, `.vtt` Transcript.

Every question is optional. Admins reword the questions, hide either one, and add questions and sections in **Admin → Forms → Submit your session content**, with View, Edit and Share like the other forms (`docs/feature-admin-console.md`).

Code: `app/lib/session-content.ts` (questions, file types, reading the form, the page's grouping), `app/components/session-content-questions.tsx`, and the shared form routes `app/routes/members/feedback*.tsx`. Answers are in `session_content`, one row per host per session; drafts are in `feedback_drafts` with kind `content`.

### Uploads

Files can be up to 5 GB, so a long Zoom recording fits. The browser sends each file in 10 MB parts to `/members/content/upload` (`app/routes/members/content-upload.ts`), which stores them as an R2 multipart upload; no single request comes near Cloudflare's request size limit. A failed part is retried three times. Submit waits until uploads finish.

Only hosts of a session that has ended can upload. The form's save checks every new file was uploaded by the person saving it. Accepted types are listed in `CONTENT_TYPES`: documents, slides, spreadsheets, pictures, video, audio and transcripts. Web pages and SVGs aren't, since they can run scripts.

Files are kept under `content/` in the media bucket and served at `/members/content/files/<key>` (`app/routes/members/content-file.ts`), never at the public `/media/` address. The route answers byte ranges, so members can skip through a recording.

## The Content page

The page lists every published session of the current edition that has ended, most recent first, grouped under day headings such as "Wednesday, March 17" in the member's time zone. A session joins the list as soon as it ends: the list is read fresh on every visit, and an open page checks again every 10 minutes. Upcoming sessions never show.

A **search bar** at the top is always in view. Search finds sessions whose title or host and co-host names hold every word typed, in any order, ignoring capitals and accents (`matchesSearch`), so "breath maria" finds María's breathwork session. Descriptions aren't searched. Beside it is the schedule's **Session type** filter, which applies as soon as it's chosen. The playlist then holds only the sessions the list shows, and **Clear search and filters** brings everything back.

Each session is a card in the schedule's style: its session type color, picture, title (linking to the session's page), hosts and co-hosts, and time. Under it is a button for each thing shared, and none for what wasn't:

- ▶ **Video**: plays in the playlist's player.
- ▶ **Recording** ↗: a shared link, opened in a new tab.
- 🔊 **Audio**: plays in the playlist's player.
- 📄 **Transcript**: opens in a new tab.
- A file button with its name and size for each other file.

The **Playlist** box sits at the top right, tall and narrow, and stays in view while the list scrolls (on a phone it comes first, above the list). It has a player and every recording, **most recently added first**, whenever its session was. Each recording is stamped with when it was first submitted (`stampAdded`): editing the form keeps a recording's stamp, so fixing a typo doesn't move it up, and a changed link counts as new. Choosing one plays it, and when it ends the next one down plays.

Each row looks like YouTube's: a picture on the left and the session's title, hosts and date on the right. The picture is the session's, by the schedule's rule (`sessionPhoto` in `app/lib/photos.ts`): the photo given with the session, else the host's profile picture, else Limicon's logo. On it:

- **Play** when the member hasn't watched it.
- **Resume** when they've watched part of it, with a red bar showing how far. It picks up where they left off.
- A grayed-out picture with **Start over** (a circular arrow) once they've watched it, which starts it from the beginning. A recording counts as watched once it ends or 95% has played.
- A lock for a participants-only recording, and an open-in-new-tab mark for a link.

The player saves the member's place every 10 seconds while it plays, and when it's paused or ends, to `/members/content/progress` (`app/routes/members/content-progress.ts`), in `content_progress`: one row per member per recording file, read only by that member, so it follows them between devices. The route saves a place only in a recording the member may open. Links play on another site, so they have no place. Each session is in it once: its video; its audio only when nobody uploaded a video; and its link only when there's neither. Links open in a new tab, since another site's player can't play on the page.

Code: `app/routes/members/content.tsx`, `gatherContent` in `app/lib/session-content.ts`, and `app/lib/session-content.server.ts`.

## Who sees what

- Every member sees every session's files.
- A recording from a session set to **Session participants only** opens only for the session's hosts and co-hosts and the people who came. Admins aren't an exception: the privacy setting holds for them too. Online, coming means joining through the app's Join link or being ticked off by a host; in person, where there's no link, a registered RSVP counts too ([`feature-sessions.md`](feature-sessions.md#attendance)). Sessions that started before the Join link existed count their registered RSVPs. Everyone else still sees its buttons, and its place in the playlist, each with a lock; choosing one opens a pop-up saying the session's privacy setting is "Session participants only". The page is never sent the recording's file key or link, and the file route checks the same rule, so neither the page's code nor a guessed address opens it.
- A place can't be gained after the fact: RSVPs close when a session ends (`rsvp` in `app/lib/rsvps.server.ts`), and a cancellation after it ends moves nobody up from the waitlist (`cancelRsvp`). Someone who RSVPs while the session is still on counts as a participant.
- Files in a draft, or taken off a form, open only for their uploader and admins, except a participants-only recording an admin didn't come to (`recordingWithheld`). The Archive shows that a content form's recording link or files changed, never what they were.

## Not built yet

- Hosting video calls in the app instead of Zoom.
- Email reminders to submit content, which wait on the app's own email sending (`docs/config-postmark.md`).
- Content from earlier editions: the page shows the current edition only.
