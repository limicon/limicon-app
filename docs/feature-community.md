# Community

The Members area's Community Discussions page (`/members/community`) works like a Facebook group for Limicon: any member posts, and everyone reacts and comments. It opens with the Limicon logo, a **View all members** button and a **Code of Conduct** button that opens `/conduct` in a new tab, then **Posts** and **Photos** tabs. Posts has a search bar, a box for writing a post, and everyone's posts. Photos (`?tab=photos`) shows every photo on a post, comment or reply in a grid, newest first, 48 at a time with **Older photos** below; choosing one opens the post it's on, at its comment. GIFs aren't listed there, as they're reactions rather than photos: a picture counts as a GIF by its `.gif` key (`listCommunityPhotos` in `app/lib/community.server.ts`). A photo leaves the tab when its post or comment is deleted or edited to take it off. Members also chat privately, one to one and in groups ([Chats](#chats)).

## Who can do what

| Who | Can |
| --- | --- |
| Every member (ticket holders and admins) | Post, with an optional photo; react; comment and reply, with an optional picture or GIF; @mention members; edit and delete their own posts and comments; report others' posts and comments; chat privately, and start group chats |
| Roles with the `admin` privilege | Also tag @everyone, delete anyone's post or comment, and read and address reports. Not read other people's chats |

The page checks each of these in its action; `app/lib/community.server.ts` touches a member's own rows only, unless the caller says they moderate.

## Posts

Posts are up to 5,000 characters, written in the same kind of editor as Announcements, with headings, bold, italic, underline, strikethrough, lists, quotes, alignment, links and emoji, but no images inside the text.

Under the editor, **Background color** opens to a choice of backgrounds, and names the one chosen: one of twelve colors, gradients and patterns, with the text large and centered on it, as on Facebook. The editor previews it. Backgrounds are for posts of up to 250 characters and 8 lines; a longer post goes up without one, and the composer says so. A post has a background or a photo (uploaded through `/upload/photo`), not both. `app/lib/post-backgrounds.ts` draws the backgrounds in CSS, and its test checks that the text is readable on each.

Comments and replies are up to 2,000 characters, with an emoji button, and bold, italic and underline from the keyboard: Ctrl or ⌘ with B, I or U. Enter sends and Shift+Enter starts a new line. Chat messages work the same way.

`app/components/social-editor.tsx` is the one editor for all of them (TipTap, loaded only in the browser). `readSocialText` in `app/lib/social-text.ts` cleans what it posts and keeps only the formatting each kind allows. `body` holds the plain text, which search, mentions, notifications, reports and the Archive use. `body_doc` holds the formatted document, only when there's formatting. Edited posts say "edited".

A comment, reply or chat message can also have one **picture or GIF**, with or without words: the 🖼️ button uploads one from the member's device, and pasting one or dropping it on the box works too (`app/components/message-field.tsx`). It's a PNG, JPEG, GIF or WebP of up to 5 MB, checked by `app/lib/image-upload.server.ts`. SVG files aren't allowed, as they can hold scripts. Before any member's picture or photo uploads (posts, comments, chats, profiles, sessions), the browser shrinks it to at most 2048 pixels on its longest side, as a JPEG or, for PNG and WebP, a WebP (`app/lib/image-shrink.ts`). That keeps a phone photo to a few hundred kilobytes, lets photos over 5 MB through once shrunk, and drops hidden details such as where it was taken. GIFs go up as they are, so they keep moving. There's no GIF search: [`selection-gif-search.md`](selection-gif-search.md) covers why it's on hold. Choosing a picture opens it full size. Community pictures go through `/upload/photo` and show at `/media/`; [chat pictures](#chats) are private.

## Reactions

Posts, comments, replies and [chat messages](#chats) take reactions, as on Facebook. Each member has one on each, which they can change or take back. On posts, comments and replies, pressing **Like** gives 👍, and the button then says **Liked** (or names the quick reaction they gave, or **Reacted** for any other emoji). Pressing it again takes their reaction back. Resting the mouse on it, or pressing the arrow beside it (the way on phones and keyboards), offers five reactions. Chat messages have no Like button: their 🙂+ button opens the same five: 👍 Like, ❤️ Love, 😮 Wow, 👏 Clap and ✋ High five. The **+** beside those opens every emoji, with a search and skin tones; the browser remembers the skin tone. The most common reactions and the total show beside the button. Resting the mouse on one names up to three people who gave it, or on the total, up to three who reacted at all, then "+4 more"; clicking opens the list of who gave each (`/members/community/reactions`, or for chat messages `/members/chats/reactions`). Reactions don't notify anyone. `app/components/reaction-bar.tsx` draws them everywhere. In chats it places its pop-up in the window (`placeBeside`), as the scrolling message list would cut it off; on phones, every reaction pop-up goes along the bottom of the screen.

`app/lib/reactions.ts` has the five, and `isEmoji`, which the server uses to refuse anything but a single emoji. The full list, from the `unicode-emoji-json` and `emojilib` packages, loads only when someone opens it. Reactions are the `reaction` column of `community_post_likes`, `community_comment_likes` and `chat_message_reactions`. Announcements posts and comments take reactions too ([`feature-updates.md`](feature-updates.md#reactions-and-comments)).

## Order

Posts with the **most recent activity** come first: the latest of when they were posted and when anyone last commented or replied. Reactions and edits don't count. The button above the posts, on the right, switches to **newest post** first (`?sort=newest`) and back. Searches and **Older posts** keep the order, and Community opens in the order the member last used ([`feature-profiles.md`](feature-profiles.md#remembered-sorting)).

## Edits

An edited comment says "edited" with the date and time of its latest edit. Choosing that shows every earlier version under the comment, newest first, each with when it was written. Edits can also add, change or remove the picture. Saving an edit stores the text and picture it replaces in `community_comment_versions`, with its `written_at`: when the comment was posted, or when it was last edited. Deleting a comment takes its versions away from members. Deleted posts and comments, and edits to either, stay in the admins' Archive with their earlier text ([`feature-admin-console.md`](feature-admin-console.md#the-archive)). Comments edited before versions were kept show only "edited" and the date. The feed shows 30 posts at a time, with **Older posts** below. A post's time links to that post alone (`?post=<id>`), which is where profiles' Recent activity points.

## Replies

Every comment has **Reply**. Replies sit under the comment they answer, one level deep as on Facebook: replying to a reply joins the same thread. The reply box starts with "@Name" of the person being answered, so they're mentioned. People who hold the Admin role show a small, quiet "admin" beside their name on posts, comments and replies, and wherever members are searched: All members, AI matches and a new chat.

## @mentions

Typing "@" and part of a name suggests current members (names and pictures only, from `/members/community/mentions`); arrow keys and Enter or a click choose one, which writes "@Full Name" in blue. The blue shows the tag works: it goes if the name is changed, and a name typed without choosing stays plain. The text keeps "@Name", and each post and comment stores who its names are in `mentions` (`app/lib/mentions.ts`), so pages link each name to its profile. The server keeps only current members whose "@Name" is still in the text.

Admins also get **@everyone**, which tags every current member. When anyone else writes "@everyone", the post or comment isn't saved and they're told only admins can use it.

## Notifications

A bell at the top right of every Members page, with the chat icon and the member's picture, shows in red how many notifications have arrived since they last opened it. Choosing it opens a pop-up of their latest 50, over whatever page they're on. Opening the pop-up clears the number (`seen_at`). Each new notification keeps a red dot until the member opens it or chooses **Mark all as read** (`read_at`). It covers Community and Announcements comments alike: `notifications` points at a Community post and comment, or at an Announcements post and comment. Members are told when someone:

- mentions them in a post or comment,
- tags @everyone,
- comments on their post, in Community or in Announcements (the post's author is notified automatically, without being typed in; replies to other people's comments don't notify them, as on Facebook), or
- replies to their comment.

Admins are also notified of each [report](#reports) and [incident report](feature-incident-reports.md), except one they made or one about their own post or comment. That notification says who addressed the report and when, or that nobody has yet. It points only at the report, so it stays when the comment is deleted, and people who stop being admins stop seeing it.

Each person gets one notification per post or comment, for the most specific reason (a mention, then a reply, then a comment on their post, then @everyone), and never for their own. Editing a post or comment notifies only people newly mentioned. Each links to its post, scrolled to the comment. Deleting a post or comment removes its notifications.

The numbers on the bell and chat icon are checked every 20 seconds while the tab is visible (`/members/alerts`, which also gives the pop-up its list). `app/components/header-alerts.tsx` draws both.

## Chats

Members message each other privately, one to one or in [groups](#group-chats), at `/members/chats`. The icon beside the bell shows in red how many messages they haven't read. Its pop-up offers **New chat**, which finds a member by name, **New group chat**, and **View chats**, the page listing their chats and groups, latest first, with both buttons at its top right. **Message** on a member's profile opens the chat with them too (`/members/chats/<profile id>`). An open chat checks for new messages and reactions every five seconds while its tab is visible (`chatVersion`), and opening a chat marks it read.

- In a one-to-one chat, both people must allow private messages (Settings, on by default), so whoever is written to can answer, and both must be current members. Otherwise they can still read an existing chat but not add to it.
- Only the people in a chat can read it in the app. Admins can't read other people's chats (PRD MSG-5). `app/lib/chats.server.ts` is the only code that reads the tables, always for the signed-in member, and they're left out of `change_log`.
- Messages can't be edited or deleted, so nothing a member writes is lost without a record. Deleting an account keeps its messages without their sender.
- Chat pictures are as private as the messages. They're stored under `chat/`, which `/media/` never serves. `/members/chats/pictures/<key>` shows one only to people who can see its message, and to its uploader. Only its uploader can send it. Browsers may keep a picture for five minutes after someone leaves a group.
- Messages take the same [reactions](#reactions) as posts, from the 🙂+ button beside each one's time, except the lines that say what someone did to a group. Only people who can see a message can see its reactions or who gave them (`/members/chats/reactions`), and only people who can write in the chat can react. Reactions don't count as new messages. Like the messages, they aren't in `change_log`.
- Chat messages can't be reported, so a report never gives admins access to a chat. A member who wants the team to see a message emails a screenshot to team@limicon.org, as the [incident report](feature-incident-reports.md) form asks. Neither kind of report takes attachments.
- Members can't block one person. Turning off private messages stops one-to-one messages from everyone, and stops anyone adding them to a group. Groups they're already in keep getting messages until they leave.

`chats` has one row per pair of members, with the last message each has read, or per group, which has a `name`. `chat_group_members` holds who's in each group, `chat_messages` every chat's messages, and `chat_message_reactions` their reactions. `reaction_changes` on `chats` goes up with each change to a chat's reactions, which tells open chats to reload.

### Group chats

Any member can start a group: they name it (up to 80 characters) and add people, up to 50 in all. Its page (`/members/chats/groups/<id>`) shows who sent each message. The button at its top right lists its people and has the group's settings.

- **Joining.** Only current members who allow private messages can be added. They're added without being asked first, and can leave at any time. Someone who left or was removed can be added again.
- **What new people see.** Only messages from when they were added (`joined_after_id`), so what was said before stays with the people who were there.
- **Changes.** Anyone in the group can add people, rename it or leave. Its organizer can also remove people. The organizer is the current member who has been in it longest, starting with its creator, so a group always has one while it has a current member.
- **Who did what.** Starting or renaming the group, and adding, removing or leaving, each show in the chat as a line such as "Ada added Grace" (`event` in `chat_messages`). These count as new messages, so being added shows on the chat icon.
- **Leaving.** Anyone who leaves or is removed can't read the group any more, and goes to their chats if it's open. Their messages stay.
- **Private messages off.** Members who turn them off can still read their groups and leave them, but can't write, add people or rename them.

Group changes lock the group's row first (`inGroup` in `app/lib/chats.server.ts`), so they and its messages happen one at a time. Chat messages have no threaded replies, which PRD MSG-2 asks for in groups.

## Reports

**Report**, under anyone else's post, comment or reply, opens a pop-up that quotes it, with its picture, and asks whether it violates the Code of Conduct. After **Yes, submit report**, it says "Reported to the Organizing Team", only to the member who reported it. A member can report each version of a post or comment once, so an edited one can be reported again. A post is reported apart from the comments on it. Chat messages can't be reported.

Admins see reports at `/admin/reports` ([`feature-admin-console.md`](feature-admin-console.md)), from **Urgent tasks**, which opens the post itself, or from Forms; both say how many are left to address. An admin writes how it was addressed, ticks "This has been addressed" and saves. The first to do so is recorded with the date; nobody can change it in the app. The **Record** table keeps every report: who it's about, the date of the violation (when the reported text was written), who reported it and when, who addressed it, how, the date, and the post or comment itself.

`community_reports` copies the names, the text, the picture and its earlier versions when it's reported, so the record stays whole if the post or comment is edited or deleted, or an account is deleted. A comment's earlier versions come from `community_comment_versions`, and a post's from its edits in `change_log`. Pictures are kept by their keys, as deleting a post or comment leaves its picture in storage. Every admin can read every report at `/admin/reports`, including an admin it's about, but that admin isn't notified of it: the bell, alerts, Urgent tasks and the badges leave it out. Nobody can address a report about themselves, so another admin has to (`addressReport` checks).

## Search

The search bar (`?q=`) finds posts whose text, comments or author's name contain the words, ignoring case, and opens their comments.

## All members

**View all members** opens `/members/people`, everyone A to Z by first name, under one search bar where members describe who they're looking for and AI lists the best matches. docs/feature-profiles.md covers it (Finding members) and the profiles it links to.

## The profile menu

Every Members page shows the member's picture (or initials) in the top right, beside the bell. Choosing it opens **View Profile**, **Edit Profile**, **Members** (in Immersive only, which has no side menu) and **Settings** (`/members/settings`), where members choose whether their profile shows their email, whether others can message them and whether they're listed under All members.
