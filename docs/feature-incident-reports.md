# Incident reports

Members tell the Organizing Team when someone was hurt or felt unsafe, property was damaged, or something went against the Code of Conduct, online or in person. Reporting a Community comment is separate ([`feature-community.md`](feature-community.md#reports)).

## The form

**Incident Report** is in the picture menu at the top right of every Members page, and opens `/members/incident`. Anyone who can open the Members area can send one.

- Above the questions, the form says to contact emergency services first in immediate danger, who can read the report, and that it's kept. It then shows the whole Code of Conduct, from the same source as `/conduct`, so edits in the console show in both.
- The questions follow the West Suburban Homeschool Nature Group's [incident report](https://www.wshng.org/contact/incident-report), adapted to Limicon: following up, when and where, the kind of incident, the people involved, what happened and what happens next. Questions about children, guardians and supervision are about hosts, participants and witnesses here.
- The app knows who is reporting, so the form doesn't ask for a name or email, and reports can't be anonymous to admins. Reporters can ask that the people involved not be told who reported it.
- The kinds of incident are the Code of Conduct's examples, then conflict, injury, property damage and Other. They're in `app/lib/incidents.ts`, so **editing the Code of Conduct in the console doesn't change them**.
- In the three names answers (harmed or affected, others involved, and who was hosting or saw it), typing `@` suggests members to tag, as in Community. Tags tell admins exactly who was meant, link to their profiles in the console, and **notify nobody**. Only current members whose `@Name` is still in the answer are kept.
- The role questions ask what each person was doing **at the time**, since everyone is a member and any member can host. Host and participant apply to the session or gathering where it happened, so they aren't offered for something in Community, Announcements or a private chat (`rolesAt`).
- The date can't be in the future where the reporter is. The time is optional and kept with their time zone.
- Text over its limit is refused, not cut. Members can't save a draft, attach files, or see, edit or delete a report they sent. The form asks for screenshots to be emailed to team@limicon.org, and says who can see them there and that admins can't see private chats ([`feature-community.md`](feature-community.md#chats)). The confirmation gives that address again, for screenshots and changes. Emailed screenshots stay in the inbox, apart from the report.

`app/lib/incidents.ts` holds the questions, choices and checks, for both the form and the console. Admins reword the form's questions, hints, choices and introduction in the console's Forms pages (`app/lib/form-wording.ts`), delete any of its questions but "What happened?" ([`feature-admin-console.md`](feature-admin-console.md#the-members-forms)), and add their own questions and sections (`app/lib/form-builder.ts`); a report sent after a question was deleted has no answer to it, and earlier reports keep theirs; the admin Incident reports page keeps the original wording of built-in questions and lists answers to added ones after them. When a choice is dropped, older reports show its key.

## Addressing reports

Every other active admin gets a notification on the bell. It names the reporter, holds none of the answers, and says whether the report has been addressed, and by whom. People who stop being admins stop seeing it. team@limicon.org also gets an email with the report's answers, in the body and attached as a file, so the team can read it outside the console. A report hidden from someone emails only that a report came in, with no name or answers, since they may read team@. When the reporter ticked the box to hide it and tagged someone with a role, team@ gets nothing (`mayTellTeam`), because every admin can open team@ and the notice would give the report away; it's still sent if no other admin is left to hear of it on the bell ([`feature-admin-console.md`](feature-admin-console.md#emails-campaigns-and-automations)). The form's "who can read the report" text should say that the team's inbox gets it.

Admins read reports at `/admin/incidents` (**Incident reports**), from **Urgent tasks** or from Forms, both of which say how many are left to address. What the reporter wants comes first. An admin writes how it was addressed, ticks "This has been addressed" and saves. The first to do so is recorded, and nobody can change it in the app. An admin tagged under any of the names questions can't address the report, even when it isn't hidden from them (`isTaggedIn`): the form doesn't say who a report is against, so every tag counts. A name typed without a tag can't be matched to an account.

## Who can see a report

Every admin sees every report unless the reporter ticks **Hide this report from the people I've tagged**, after the questions about the people involved. A private report is then hidden from everyone tagged in it: those admins don't get the bell notification, and don't see it at `/admin/incidents`, under Urgent tasks, in any count, or in the Archive. They can't mark it addressed. Every other admin sees it as usual, with a **Private** badge naming who it's hidden from. The box needs at least one tag, and a report that tags someone the app can't match, such as a member who changed their name while it was being written, isn't sent, so a reporter can't think a report is hidden when it isn't. The form's "Who sees this" note says so, unless admins deleted the box, when every admin sees every report.

Admins can add a **Tag admins** question to the form ([`feature-admin-console.md`](feature-admin-console.md#the-members-forms)), such as "If this report is about an admin, type their name". Every admin tagged there is left out the same way, whether or not the box is ticked, and the report shows a **Hidden** badge naming them (**Private** when the box is ticked too). Tagging an admin there also satisfies the box's need for a tag. If someone tagged there has stopped being an admin meanwhile, the report isn't sent, and the form says so.

A report can't become private after it's sent, and nothing stops a reporter from tagging every admin.

## Data

`incident_reports` has one row per report, with the names and the reporter's email copied in, so it stays whole if an account is deleted. `affected_mentions`, `others_mentions` and `witness_mentions` keep each names answer's tags, `private` the box, and `hidden_from` everyone tagged when it's ticked plus the admins tagged in a Tag admins question (their ids and names are also in that answer in `added_answers`). Every read in `app/lib/incidents.server.ts`, the bell's query in `community.server.ts` and `listArchive` take the admin reading and leave out reports hidden from them. `change_log` keeps new reports and changes in full, so the admins' Archive has them too. `app/lib/incidents.server.ts` reads and writes the table; its callers check who may. `notifications.incident_id` links each notification to its report.

The migration, `20261130220000_incident_reports.sql`, must run after `20261130010000_community_reports.sql`, because both set the kinds of notification allowed. `20261207160000_incident_privacy.sql` adds the tags and privacy.
