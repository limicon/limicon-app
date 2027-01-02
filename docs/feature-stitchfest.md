# Stitchfest

Status: built, 2026-12-30.

Stitchfest is an event at Limicon where members present their work, each piece a "stitch", and people vote. Members apply on a form; the ones the Organizing Team approves are listed on the Stitchfest page. Voting isn't built.

## The members' page

**Stitchfest** is in the Members area's menu with the forms, right under Choose Your Own Adventure and above the line before Share Limicon. While admins hide that form, it's the last of the group. In Immersive, which has no side menu on Home, Home's profile picture menu has it instead. The page (`/members/stitchfest`) has:

- When it is, in the member's own time zone, and its description. Until admins set a date it says the date and time are still to come.
- **Submit my application**, which opens the form. It goes while the form is hidden.
- The member's own applications still waiting for approval, by title.
- **Presenting at this year's Stitchfest:** every approved application, newest submission first, so people see new ones as they come in, one to a row: its photo, or the member's profile picture without one, then the title, the member's name (a link to their profile), the description, what they're looking for, which helps people connect, and a link to the project. Applications from deactivated accounts are left out.

Members never see each other's email addresses there.

## The application

The form (`/members/stitchfest/apply`) shows the member's name and email from their account, then asks for a Stitch Title (required, 80 characters), a Photo, a Stitch Description (required), what they're Looking for (required: collaborators, funding, advisors, or Other with a text box) and a Project link. The description takes 100 words: the form asks for three sentences, and 100 is about five. A member can send more than one application.

It's one of the built-in forms (`stitchfest` in `app/lib/form-wording.ts`), so admins view, reword, add to, share and hide it under **Forms** ([`feature-admin-console.md`](feature-admin-console.md#the-members-forms)). Photo and Project link can be hidden or made required.

## In the console

Everything here takes the `settings` privilege, like Forms.

- **Stitchfest**, a tab of each event under Limicon Events, is where admins add that event's Stitchfest: its date, start, optional end, time zone and description. Once added, the same tab edits it. Next year's can be set up before that event is live. **Edit event**, on the form's row under Forms, and **Edit** on the members' page open the current event's.
- **Submissions**, on the same row, lists every application: those to approve, those on the page, and those declined. **Approve** puts one on the members' page. **Decline** leaves it off, and **Take off the page** moves an approved one to Declined; both ask first, and either can be approved again. Members aren't told of a decision: an approved application shows on the page, and a declined one stops showing as waiting.
- A badge beside the form under **Forms** in the menu counts applications waiting, as part of Forms' own number. Each admin can turn it off in their Settings ([`feature-admin-console.md`](feature-admin-console.md#badges)).

Approvals, declines and changes to the event are in the Archive.

## How it's kept

Both tables belong to an edition, so each year's Stitchfest starts empty. `stitchfest_events` has the event's details, and `stitchfest_applications` the applications with their `status` (`pending`, `approved` or `declined`) and who decided. `app/lib/stitchfest.ts` has the checks and limits, `stitchfest.server.ts` the queries, and `components/stitch-ui.tsx` the form's questions, which the console's preview shares.
