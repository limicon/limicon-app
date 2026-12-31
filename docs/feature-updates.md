# Announcements

The Members area's Announcements page (`/members/updates`) works like a blog: the Organizing Team posts news, and members read, react and comment. Posts run newest first.

## Who can do what

| Who | Can |
| --- | --- |
| Every member (ticket holders and admins) | Read posts, react to posts and comments, comment with an optional picture or GIF, edit and delete their own comments |
| Roles with the `updates` privilege ("Post announcements to the website") | Also add posts, edit their own posts, save templates and update those they made, upload images and files into posts, and see edited comments |
| Admin | Also edit and delete any post, delete any comment, and update and delete any template |

Posters can't delete posts or templates, matching the privilege's "add content but not remove it". The page checks each of these in its loader and action; nothing else reads the tables.

## Posts

People who can post see **+ Add new post** at the top of the page. A post has a title and a body written in the same rich text editor as the website's pages: formatting, headings, lists, links, images and files. **Start from** offers a blank post or a [template](#templates); choosing one replaces what's written, after asking.

### Emailing a post

Every post shows on the website and in members' notifications. An **Email** dropdown on the new post page chooses who also gets it by email, among the members who can open Announcements (this Limicon's ticket holders and role holders), never its author:

- **Email members who chose Announcements emails** (the default): members whose Settings choice "A new post in Announcements" is on, through Postmark's Updates stream.
- **Email all members, regardless of their settings**: for notices everyone needs. It goes through the Account and sessions stream, which has no unsubscribe link, and reaches members who turned the choice off or unsubscribed from Announcements emails. It shouldn't carry anything promotional.
- **Don't email it.**

The email is the "A new post in Announcements" automation ([`feature-admin-console.md`](feature-admin-console.md#emails-campaigns-and-automations)), whose wording admins edit there: its title and a link to it in Announcements. Editing a post afterwards sends nothing.

## Templates

Everyone who can post shares one list of templates, starts from any of them and can save new ones. They can update only those they made (`author_id`), so to change someone else's they save it as a new template. Admins can update or delete any, for example to delete an old one that a new one replaces. An admin's update doesn't change who made the template, so its maker can still update it. Nobody is recorded as Newsletter's maker, so only admins can update it. The server checks all of this (`updates-templates.ts`). The buttons are on the new post page:

- **Save as template**, on a blank post or with a template open that they can't update, asks for the template's title, which is its name in the **Start from** list. No two templates can have the same name, ignoring case. The new template is then the one open.
- **Update template** takes its place while a template they can update is open. It asks "Are you sure you want to update this template?" and says that Yes overwrites the previous version. The pop-up starts on No, so a stray Enter changes nothing. Yes replaces the template's post title and body, and keeps its name.
- **Delete template**, beside **Start from** and only for admins, appears while a template is open. It asks first, also starting on No. Posts made from the template don't change, and what's written stays, as a blank post.

Saving and updating keep the post title and body as they are now, without posting them or losing what's written. A template needs some writing in its body, but its post title can be empty.

Every version is kept in the admins' [Archive](feature-admin-console.md#the-archive): choose **Announcements templates** under **What**. Under each update, **See the earlier version** shows the version it replaced, and **Bring back this version** makes that the current one. The version it replaces is kept too, so this can be undone the same way. Deleted templates are there too, with **Restore**. One can't be restored while another template has its name, and has to be restored before its earlier versions can be brought back. Templates can't be renamed in the app.

Templates are in `update_templates`. `update_posts.template` has the id of the one a post started from; changing or deleting a template never changes posts. Newsletter is a placeholder until its layout is written: an admin can open it, write the layout and choose **Update template**.

## New updates

Until a member opens Announcements, the Announcements link in the Members menu shows, in red, how many posts others have added since their last visit. The dashboard's Limicon Announcements box counts from the last dashboard visit instead ([`feature-profiles.md`](feature-profiles.md#dashboard)). `update_last_seen` keeps when each member last opened the page; the Members layout records the visit and counts.

## Reactions and comments

Posts, comments and replies take the same emoji reactions as Community ([`feature-community.md`](feature-community.md#reactions)), kept in `update_post_likes` and `update_comment_likes`. Each post has a small comment box underneath: type and press Enter or **Comment**. Comments stay folded away behind **View comments (n)**, which is hidden while a post has none. Comments are plain text, up to 2,000 characters, and can have one picture or GIF, with or without words, as in Community (`WithPicture` in `app/components/message-field.tsx`).

Every comment has **Reply**. Replies sit under the comment they answer, one level deep, and the reply box starts with "@Name" of the person answered, who is notified. A comment notifies the post's author; a reply notifies only the person answered, not the post's author, as on Facebook. Comments take @mentions with name suggestions, and admins may tag @everyone, as in Community (docs/feature-community.md, which also covers the bell). People who hold the Admin role show "(admin)" beside their name on comments. A notification about an Announcements comment opens Announcements with that post's comments showing.

## Edited comments

Members can edit their own comments, which then show "edited". Each edit is kept in `update_comment_edits` with the text and picture before and after. Everyone who can post sees a notice at the top of Announcements listing unreviewed edits, until one of them presses **Mark as seen**. Email notices can follow once the app sends email (`selection-email.md`).

## Code

- `app/routes/members/updates.tsx`: the page and its actions (react, comment, edit and delete comments, delete posts, mark edits seen).
- `app/routes/members/updates-new.tsx`, `updates-edit.tsx` and `app/components/update-post-form.tsx`: writing and editing posts.
- `app/routes/members/updates-templates.ts`: saving, updating and deleting templates.
- `app/lib/updates.ts` (form checks) and `app/lib/updates.server.ts` (queries).
- `supabase/migrations/20261119070000_updates_posts.sql`, `20261202012000_updates_reactions_pictures.sql` and `20261202020000_update_templates.sql`: the tables.
