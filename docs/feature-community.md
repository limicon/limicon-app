# Community

The Members area's Community page (`/members/community`) works like a Facebook group for Limicon: any member posts, and everyone likes and comments. It opens with the Limicon logo, a **View all members** button and a **Code of Conduct** button that opens `/conduct` in a new tab, then a search bar, a box for writing a post, and everyone's posts. Members also chat privately ([Chats](#chats)).

## Who can do what

| Who | Can |
| --- | --- |
| Every member (ticket holders and admins) | Post, with an optional photo; like; comment and reply; @mention members; edit and delete their own posts and comments; report others' posts and comments; chat privately |
| Roles with the `admin` privilege | Also tag @everyone, delete anyone's post or comment, and read and address reports. Not read other people's chats |

The page checks each of these in its action; `app/lib/community.server.ts` touches a member's own rows only, unless the caller says they moderate.

## Posts

Posts are up to 5,000 characters, written in the same kind of editor as Updates, with headings, bold, italic, underline, strikethrough, lists, quotes, alignment, links and emoji, but no images inside the text.

Under the editor, members pick a **background**: one of twelve colors, gradients and patterns, with the text large and centered on it, as on Facebook. The editor previews it. Backgrounds are for posts of up to 250 characters and 8 lines; a longer post goes up without one, and the composer says so. A post has a background or a photo (uploaded through `/upload/photo`), not both. `app/lib/post-backgrounds.ts` draws the backgrounds in CSS, and its test checks that the text is readable on each.

Comments and replies are up to 2,000 characters, with an emoji button, and bold, italic and underline from the keyboard: Ctrl or ⌘ with B, I or U. Enter sends and Shift+Enter starts a new line. Chat messages work the same way.

`app/components/social-editor.tsx` is the one editor for all of them (TipTap, loaded only in the browser). `readSocialText` in `app/lib/social-text.ts` cleans what it posts and keeps only the formatting each kind allows. `body` holds the plain text, which search, mentions, notifications, reports and the Archive use. `body_doc` holds the formatted document, only when there's formatting. Edited posts say "edited".

## Order

Posts with the **most recent activity** come first: the latest of when they were posted and when anyone last commented or replied. Likes and edits don't count. The button above the posts, on the right, switches to **newest post** first (`?sort=newest`) and back. Searches and **Older posts** keep the order; opening Community again starts from recent activity.

## Edits

An edited comment says "edited" with the date and time of its latest edit. Choosing that shows every earlier version under the comment, newest first, each with when it was written. Saving an edit stores the text it replaces in `community_comment_versions`, with its `written_at`: when the comment was posted, or when it was last edited. Deleting a comment takes its versions away from members. Deleted posts and comments, and edits to either, stay in the admins' Archive with their earlier text ([`feature-admin-console.md`](feature-admin-console.md#the-archive)). Comments edited before versions were kept show only "edited" and the date. The feed shows 30 posts at a time, with **Older posts** below. A post's time links to that post alone (`?post=<id>`), which is where profiles' Recent activity points.

## Replies

Every comment has **Reply**. Replies sit under the comment they answer, one level deep as on Facebook: replying to a reply joins the same thread. The reply box starts with "@Name" of the person being answered, so they're mentioned. People who hold the Admin role show "(admin)" beside their name on comments and replies.

## @mentions

Typing "@" and part of a name suggests current members (names and pictures only, from `/members/community/mentions`); arrow keys and Enter or a click choose one, which writes "@Full Name". The text keeps "@Name", and each post and comment stores who its names are in `mentions` (`app/lib/mentions.ts`), so pages link each name to its profile. The server keeps only current members whose "@Name" is still in the text.

Admins also get **@everyone**, which tags every current member. When anyone else writes "@everyone", the post or comment isn't saved and they're told only admins can use it.

## Notifications

A bell at the top right of every Members page, with the chat icon and the member's picture, shows in red how many notifications have arrived since they last opened it. Choosing it opens a pop-up of their latest 50, over whatever page they're on. Opening the pop-up clears the number (`seen_at`). Each new notification keeps a red dot until the member opens it or chooses **Mark all as read** (`read_at`). It covers Community and Updates comments alike: `notifications` points at a Community post and comment, or at an Updates post and comment. Members are told when someone:

- mentions them in a post or comment,
- tags @everyone,
- comments on their post, in Community or on Updates (the post's author is notified automatically, without being typed in; replies to other people's comments don't notify them, as on Facebook), or
- replies to their comment.

Admins are also notified of each [report](#reports) and [incident report](feature-incident-reports.md), except one they made. That notification says who addressed the report and when, or that nobody has yet. It points only at the report, so it stays when the comment is deleted, and people who stop being admins stop seeing it.

Each person gets one notification per post or comment, for the most specific reason (a mention, then a reply, then a comment on their post, then @everyone), and never for their own. Editing a post or comment notifies only people newly mentioned. Each links to its post, scrolled to the comment. Deleting a post or comment removes its notifications.

The numbers on the bell and chat icon are checked every 20 seconds while the tab is visible (`/members/alerts`, which also gives the pop-up its list). `app/components/header-alerts.tsx` draws both.

## Chats

Members message each other privately, one to one, at `/members/chats`. The icon beside the bell shows in red how many messages they haven't read. Its pop-up offers **New chat**, which finds a member by name, and **View chats**, the page listing their chats, latest first, with **New chat** at its top right. **Message** on a member's profile opens the chat with them too (`/members/chats/<profile id>`). An open chat checks for new messages every five seconds while its tab is visible, and opening a chat marks it read.

- Both people must allow private messages (Settings, on by default), so whoever is written to can answer, and both must be current members. Otherwise they can still read an existing chat but not add to it.
- Only the two people in a chat can read it, admins included (PRD MSG-5). `app/lib/chats.server.ts` is the only code that reads the tables, always for the signed-in member, and they're left out of `change_log`.
- Messages can't be edited or deleted, so nothing a member writes is lost without a record. Deleting an account keeps its messages without their sender.
- Members can't report a chat message or block one person. Turning off private messages stops messages from everyone.

`chats` has one row per pair of members, with the last message each has read; `chat_messages` holds the messages.

## Reports

**Report**, under anyone else's post, comment or reply, opens a pop-up that quotes it, with a post's photo, and asks whether it violates the Code of Conduct. After **Yes, submit report**, it says "Reported to the Organizing Team", only to the member who reported it. A member can report each version of a post or comment once, so an edited one can be reported again. A post is reported apart from the comments on it. Chat messages can't be reported.

Admins see reports at `/admin/reports` ([`feature-admin-console.md`](feature-admin-console.md)), whose menu item says how many are left to address. An admin writes how it was addressed, ticks "This has been addressed" and saves. The first to do so is recorded with the date; nobody can change it in the app. The **Record** table keeps every report: who it's about, the date of the violation (when the reported text was written), who reported it and when, who addressed it, how, the date, and the post or comment itself.

`community_reports` copies the names, the text and its earlier versions when it's reported, so the record stays whole if the post or comment is edited or deleted, or an account is deleted. A comment's earlier versions come from `community_comment_versions`, and a post's from its edits in `change_log`. A post's photo is kept by its key, as deleting a post leaves the photo in storage. Every admin sees every report, including an admin it's about.

## Search

The search bar (`?q=`) finds posts whose text, comments or author's name contain the words, ignoring case, and opens their comments.

## All members

**View all members** opens `/members/people`, everyone A to Z by first name, under one search bar where members describe who they're looking for and AI lists the best matches. docs/feature-profiles.md covers it (Finding members) and the profiles it links to.

## The profile menu

Every Members page shows the member's picture (or initials) in the top right, beside the bell. Choosing it opens **View Profile**, **Edit Profile** and **Settings** (`/members/settings`), where members choose whether their profile shows their email, whether others can message them and whether they're listed under All members.
