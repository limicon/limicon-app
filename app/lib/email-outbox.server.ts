/**
 * Queues automated emails and sends the ones due, from the every-minute cron (workers/app.ts).
 * Tickets and notifications queue themselves through database triggers, incident reports where
 * they're saved, hosts' reminders and thank-yous and the week-before reminder from the cron by the clock, and the rest here by
 * the code where they happen. Each email's fields are filled in when it's sent, from the
 * database as it is then, so a member who changed their Settings or read the notification in the
 * meantime isn't emailed.
 */
import { alertWords, readUpdate } from "./admin-alert-email.server";
import { needsYou, updateDoc } from "./admin-alerts";
import { queueAlert } from "./admin-alerts.server";
import { sendAutomation } from "./automations.server";
import { notificationPath } from "./community";
import { TEAM_EMAIL } from "./contact";
import type { Db } from "./db.server";
import type { EmailAnswers } from "./email-answers";
import type { RichNode } from "./rich-text";
import { FEEDBACK_FORM_IDS } from "./feedback";
import { formAnswers } from "./feedback-answers";
import { getHostFeedback } from "./feedback.server";
import { fullTime, fullTimeRange } from "./format-time";
import { getMemberForm } from "./form-wording.server";
import { incidentRows } from "./incident-answers";
import { getIncident, mayTellTeam } from "./incidents.server";
import { PostmarkError, type PostmarkStream } from "./postmark.server";
import { choiceForNotification, firstNameOrThere, MAX_ATTEMPTS, retryDelayMinutes, wantsEmail } from "./email-outbox";

/** The most emails one cron run sends, well inside a Worker's limit on outgoing requests. */
const PER_RUN = 40;

const personName = (alias: string) =>
  `coalesce(nullif(trim(concat_ws(' ', ${alias}.first_name, ${alias}.last_name)), ''), 'A member')`;

/**
 * Emails a new Announcements post to the members who can open Announcements, that is this Limicon's ticket
 * holders and role holders, but its author: those who chose "A new post in Announcements" in Settings, or
 * with `everyone`, all of them, for notices everyone needs (docs/feature-updates.md#emailing-a-post).
 * The lock skips anyone whose account is being deleted, as in `notifyAdmins` (community.server.ts).
 */
export async function queueUpdatePostEmails(db: Db, args: { postId: string; editionId: number | null; authorId: string; everyone: boolean }): Promise<void> {
  await db`
    insert into public.email_outbox (automation, profile_id, update_post_id, to_everyone, dedupe)
    select 'notify_update_post', p.id, ${args.postId}, ${args.everyone}, 'update_post:' || ${args.postId} || ':' || p.id
    from public.profiles p
    where p.id <> ${args.authorId} and p.deactivated_at is null
      and (${args.everyone} or (p.email_notifications and 'update_post' = any(p.email_notify)))
      and (exists (select 1 from public.tickets t where t.profile_id = p.id and t.edition_id = ${args.editionId ?? -1} and t.status in ('paid', 'comp'))
        or exists (select 1 from public.admin_permissions a where a.profile_id = p.id))
    for key share of p
    on conflict (dedupe) do nothing
  `;
}

/** Tells team@limicon.org that a host reported tensions or asked for support, once per session and host. */
export async function queueTensionAlert(db: Db, args: { sessionId: string; hostId: string }): Promise<void> {
  await db`
    insert into public.email_outbox (automation, session_id, about_profile_id, dedupe)
    values ('tension_alert', ${args.sessionId}, ${args.hostId}, 'tension:' || ${args.sessionId} || ':' || ${args.hostId})
    on conflict (dedupe) do nothing
  `;
  await queueAlert(db, "host_support", { event: `${args.sessionId}:${args.hostId}`, actor: args.hostId, sessionId: args.sessionId });
}

/**
 * Queues each host's and co-host's emails that are due by the clock, for Limicon sessions only
 * (Liminal Calendar's own events have no edition): the reminder a day before a session, for one
 * starting in two to 24 hours, and the thank-you once it has ended, within a day.
 */
export async function queueHostEmails(db: Db): Promise<void> {
  await db`
    insert into public.email_outbox (automation, profile_id, session_id, dedupe)
    select 'host_reminder', h.profile_id, s.id, 'host_reminder:' || s.id || ':' || h.profile_id
    from public.sessions s join public.session_hosts h on h.session_id = s.id
    where s.published and s.edition_id is not null
      and s.starts_at > now() + interval '2 hours' and s.starts_at <= now() + interval '24 hours'
    on conflict (dedupe) do nothing
  `;
  await db`
    insert into public.email_outbox (automation, profile_id, session_id, dedupe)
    select 'host_follow_up', h.profile_id, s.id, 'host_follow_up:' || s.id || ':' || h.profile_id
    from public.sessions s join public.session_hosts h on h.session_id = s.id
    where s.published and s.edition_id is not null
      and s.ends_at <= now() and s.ends_at > now() - interval '1 day'
    on conflict (dedupe) do nothing
  `;
}

/**
 * Asks someone signed in who has just started registering whether they're still interested, 24 hours from now.
 * `prepare` drops it if they've paid by then. Once per person and edition: the queue forgets
 * finished emails after a week, so anyone sent one in the last six months is left out too.
 */
export async function queueRegistrationNudge(db: Db, args: { userId: string; editionId: number }): Promise<void> {
  await db`
    insert into public.email_outbox (automation, profile_id, dedupe, send_after)
    select 'registration_unfinished', ${args.userId}, 'registration_unfinished:' || ${args.editionId}::text || ':' || ${args.userId}::text, now() + interval '24 hours'
    where not exists (
      select 1 from public.email_sends
      where automation = 'registration_unfinished' and profile_id = ${args.userId} and sent_at > now() - interval '6 months'
    )
    on conflict (dedupe) do nothing
  `;
}

/**
 * Queues the reminder that Limicon is next week, for each ticket holder, from seven days before it
 * starts. Someone who gets a ticket within the next day is included; later ones aren't, since the
 * wording says next week. The day is shorter than finished emails are kept, so nobody gets two.
 */
export async function queueEventReminders(db: Db): Promise<void> {
  await db`
    insert into public.email_outbox (automation, profile_id, ticket_id, dedupe)
    select distinct on (t.edition_id, t.profile_id) 'event_reminder', t.profile_id, t.id, 'event_reminder:' || t.edition_id || ':' || t.profile_id
    from public.tickets t join public.editions e on e.id = t.edition_id
    where t.status in ('paid', 'comp') and t.profile_id is not null
      and e.starts_at > now() + interval '6 days' and e.starts_at <= now() + interval '7 days'
    order by t.edition_id, t.profile_id, t.id
    on conflict (dedupe) do nothing
  `;
}

type OutboxRow = {
  id: number;
  automation: string;
  profileId: string | null;
  ticketId: number | null;
  notificationId: number | null;
  updatePostId: string | null;
  sessionId: string | null;
  incidentId: string | null;
  aboutProfileId: string | null;
  toEveryone: boolean;
  attempts: number;
  alert: string | null;
  taskId: string | null;
  taskCommentId: string | null;
  threadId: string | null;
  reportId: string | null;
  discussionPostId: string | null;
  discussionCommentId: string | null;
  guestId: string | null;
};

type Prepared = {
  to: string;
  profileId: string | null;
  values: Record<string, string>;
  stream?: PostmarkStream;
  answers?: { form: EmailAnswers; intro: string };
  below?: RichNode[];
};

/** A host's Session Host Feedback as admins read it, worded as the form is now. */
async function hostFeedbackAnswers(db: Db, hostId: string, sessionId: string, title: string): Promise<EmailAnswers | null> {
  const [sent, { wording, additions }] = await Promise.all([getHostFeedback(db, hostId, sessionId), getMemberForm(db, FEEDBACK_FORM_IDS.host)]);
  if (!sent) return null;
  const hidden = additions.hidden.map((key) => wording[key]!);
  return { title: `Session Host Feedback: ${title}`, rows: formAnswers({ host: sent, added: sent.added }, wording, hidden) };
}

type Recipient = { email: string | null; firstName: string | null; deactivated: boolean; emailNotifications: boolean; emailNotify: string[] };

async function recipient(db: Db, profileId: string): Promise<Recipient | null> {
  const [row] = await db<Recipient[]>`
    select u.email, p.first_name as "firstName", p.deactivated_at is not null as deactivated,
           p.email_notifications as "emailNotifications", p.email_notify as "emailNotify"
    from public.profiles p join auth.users u on u.id = p.id
    where p.id = ${profileId}
  `;
  return row && row.email && !row.deactivated ? row : null;
}

/** Who an outbox email goes to and its fields, or null when it should no longer be sent. */
async function prepare(db: Db, row: OutboxRow, origin: string): Promise<Prepared | null> {
  if (row.automation === "tension_alert") {
    const [about] = await db<{ host: string; title: string }[]>`
      select ${db.unsafe(personName("p"))} as host, s.title
      from public.sessions s, public.profiles p
      where s.id = ${row.sessionId} and p.id = ${row.aboutProfileId}
    `;
    if (!about) return null;
    const form = await hostFeedbackAnswers(db, row.aboutProfileId!, row.sessionId!, about.title);
    return {
      to: TEAM_EMAIL,
      profileId: null,
      values: { host: about.host, "session title": about.title, "form link": `${origin}/admin/forms/submissions/host` },
      ...(form ? { answers: { form, intro: `Sent by ${about.host}, who hosted ${about.title}.` } } : {}),
    };
  }

  if (row.automation === "ticket_unconnected") {
    // Someone without an account, at the address they gave the payment page. Not once it's connected or refunded.
    const [guest] = await db<{ email: string; firstName: string; secret: string; year: number }[]>`
      select g.payer_email as email, g.first_name as "firstName", g.secret, e.year
      from public.guest_registrations g join public.editions e on e.id = g.edition_id
      where g.id = ${row.guestId} and g.payer_email is not null and g.duplicate_for is null
        and exists (select 1 from public.orders o where o.guest_id = g.id and o.status = 'paid')
    `;
    if (!guest) return null;
    return {
      to: guest.email,
      profileId: null,
      values: { "first name": firstNameOrThere(guest.firstName), year: String(guest.year), "finish link": `${origin}/tickets?finish=${guest.secret}` },
    };
  }

  if (row.automation === "incident_report") {
    const report = row.incidentId ? await getIncident(db, row.incidentId) : null;
    if (!report || !(await mayTellTeam(db, report.id))) return null;
    // Admins it's hidden from may read team@, so it then says only that a report came in.
    const hidden = report.hiddenFrom.length > 0;
    const values = { reporter: hidden ? "A member" : report.reporterName, "report link": `${origin}/admin/incidents` };
    if (hidden) return { to: TEAM_EMAIL, profileId: null, values };
    const sent = new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeZone: "UTC" }).format(report.createdAt);
    return {
      to: TEAM_EMAIL,
      profileId: null,
      values,
      answers: { form: { title: `Incident report from ${report.reporterName}, ${sent}`, rows: incidentRows(report) }, intro: `Sent by ${report.reporterName} through the Members area's Incident Report form.` },
    };
  }

  if (!row.profileId) return null;
  const to = await recipient(db, row.profileId);
  if (!to) return null;
  const base = { to: to.email!, profileId: row.profileId };
  const firstName = firstNameOrThere(to.firstName);

  const settingsLink = `${origin}/admin/settings`;

  switch (row.automation) {
    case "admin_alert": {
      const words = await alertWords(db, { ...row, profileId: row.profileId });
      if (!words) return null;
      return { ...base, values: { "first name": firstName, what: words.what, details: words.details, link: origin + words.path, "settings link": settingsLink } };
    }
    case "admin_update": {
      const update = await readUpdate(db, row.profileId);
      // Nothing needs them: no email.
      if (!update) return null;
      return { ...base, values: { "first name": firstName, count: needsYou(update), "settings link": settingsLink }, below: updateDoc(update, origin) };
    }
    case "ticket_confirmation":
    case "comp_ticket": {
      const [ticket] = await db<{ year: number }[]>`
        select e.year from public.tickets t join public.editions e on e.id = t.edition_id
        where t.id = ${row.ticketId} and t.status in ('paid', 'comp')
      `;
      if (!ticket) return null;
      return { ...base, values: { "first name": firstName, year: String(ticket.year), "members link": `${origin}/members` } };
    }
    case "registration_unfinished": {
      // Paying, whether or not they came back from Stripe, gives the ticket and starts the tour.
      // An unpaid order doesn't count: they may have left Stripe's page without paying.
      const [edition] = await db<{ year: number }[]>`
        select e.year from (select * from public.editions where live order by year desc limit 1) e
        where e.registration_open and coalesce(e.ends_at > now(), true)
          and not exists (select 1 from public.tickets t where t.edition_id = e.id and t.profile_id = ${row.profileId} and t.status in ('paid', 'comp'))
          and not exists (select 1 from public.registrations r where r.edition_id = e.id and r.profile_id = ${row.profileId} and r.welcome_step is not null)
      `;
      if (!edition) return null;
      return { ...base, values: { "first name": firstName, year: String(edition.year), "registration link": `${origin}/tickets` } };
    }
    case "profile_unfinished": {
      // Not once their bio is written, they've lost the ticket, or Limicon is over.
      const [ticket] = await db<{ year: number }[]>`
        select e.year from public.tickets t
        join public.editions e on e.id = t.edition_id
        join public.profiles p on p.id = t.profile_id
        where t.id = ${row.ticketId} and t.status in ('paid', 'comp') and coalesce(trim(p.bio), '') = ''
          and coalesce(e.ends_at > now(), true)
      `;
      if (!ticket) return null;
      return { ...base, values: { "first name": firstName, year: String(ticket.year), "profile link": `${origin}/members/profile` } };
    }
    case "event_reminder": {
      // Not if the ticket was refunded, or the dates moved so that it's no longer next week.
      const [event] = await db<{ year: number; startsAt: Date; zone: string }[]>`
        select e.year, e.starts_at as "startsAt", coalesce(p.time_zone, e.start_time_zone, 'UTC') as zone
        from public.tickets t join public.editions e on e.id = t.edition_id join public.profiles p on p.id = t.profile_id
        where t.id = ${row.ticketId} and t.status in ('paid', 'comp')
          and e.starts_at > now() + interval '5 days' and e.starts_at <= now() + interval '7 days'
      `;
      if (!event) return null;
      return {
        ...base,
        values: {
          "first name": firstName,
          year: String(event.year),
          "start time": fullTime(event.startsAt, event.zone),
          "profile link": `${origin}/members/profile`,
          "settings link": `${origin}/members/settings`,
        },
      };
    }
    case "host_reminder":
    case "host_follow_up": {
      const [session] = await db<{ title: string; startsAt: Date; endsAt: Date; zone: string; upcoming: boolean; feedbackSent: boolean }[]>`
        select s.title, s.starts_at as "startsAt", s.ends_at as "endsAt", coalesce(p.time_zone, s.time_zone) as zone,
               s.starts_at > now() as upcoming,
               exists (select 1 from public.host_feedback f where f.session_id = s.id and f.profile_id = h.profile_id) as "feedbackSent"
        from public.sessions s
        join public.session_hosts h on h.session_id = s.id and h.profile_id = ${row.profileId}
        join public.profiles p on p.id = h.profile_id
        where s.id = ${row.sessionId} and s.published
      `;
      // Taken down, no longer theirs, or moved so the reminder came too late.
      if (!session) return null;
      if (row.automation === "host_reminder") {
        if (!session.upcoming) return null;
        return {
          ...base,
          values: {
            "first name": firstName,
            "session title": session.title,
            "session time": fullTimeRange(session.startsAt, session.endsAt, session.zone),
            "session link": `${origin}/members/host/${row.sessionId}`,
            "guidelines link": `${origin}/members/host/guidelines`,
          },
        };
      }
      if (session.feedbackSent || !(await getMemberForm(db, FEEDBACK_FORM_IDS.host)).shown) return null;
      return {
        ...base,
        values: { "first name": firstName, "session title": session.title, "form link": `${origin}/members/feedback/host/${row.sessionId}` },
      };
    }
    case "notify_mention":
    case "notify_reply":
    case "notify_comment": {
      const [n] = await db<{ kind: string; read: boolean; person: string; place: "community" | "updates"; postId: string | null; commentId: string | null; excerpt: string }[]>`
        select n.kind, n.read_at is not null as read, ${db.unsafe(personName("a"))} as person,
               case when n.update_post_id is not null then 'updates' else 'community' end as place,
               coalesce(n.post_id, n.update_post_id) as "postId", coalesce(n.comment_id, n.update_comment_id) as "commentId",
               left(coalesce(c.body, uc.body, p.body, up.title, ''), 140) as excerpt
        from public.notifications n
        left join public.profiles a on a.id = n.actor_id
        left join public.community_posts p on p.id = n.post_id
        left join public.community_comments c on c.id = n.comment_id
        left join public.update_posts up on up.id = n.update_post_id
        left join public.update_comments uc on uc.id = n.update_comment_id
        where n.id = ${row.notificationId}
      `;
      const choice = n && choiceForNotification(n.kind);
      if (!n || !choice || n.read || !wantsEmail(to, choice)) return null;
      return {
        ...base,
        values: {
          "first name": firstName,
          person: n.person,
          where: n.place === "updates" ? "Announcements" : "Community Discussions",
          excerpt: n.excerpt,
          link: origin + notificationPath(n),
        },
      };
    }
    case "notify_update_post": {
      if (!row.toEveryone && !wantsEmail(to, "update_post")) return null;
      const [post] = await db<{ title: string }[]>`select title from public.update_posts where id = ${row.updatePostId}`;
      if (!post) return null;
      return { ...base, ...(row.toEveryone ? { stream: "account-and-sessions" as const } : {}), values: { "first name": firstName, title: post.title, link: `${origin}/members/updates#post-${row.updatePostId}` } };
    }
    default:
      return null;
  }
}

/** Marks an email sent, refused or no longer wanted. Its row stays a week, so the same event doesn't queue it again. */
async function finish(db: Db, id: number): Promise<void> {
  await db`update public.email_outbox set done_at = now(), claimed_until = null where id = ${id}`;
}

/** Erases emails finished over a week ago, longer than the cron goes on finding any event. */
export async function purgeFinishedEmails(db: Db): Promise<void> {
  await db`delete from public.email_outbox where done_at < now() - interval '7 days'`;
}

/**
 * Sends the queued emails that are due, through Postmark. A sent or no-longer-wanted email is done
 * with, and so is one Postmark refuses for its address, such as one that unsubscribed, which
 * the automation's tracking shows. Any other failure waits longer each try, up to MAX_ATTEMPTS.
 */
export async function sendDueEmails(db: Db, args: { token: string; origin: string }): Promise<{ sent: number; dropped: number; failed: number }> {
  const rows = await db<OutboxRow[]>`
    update public.email_outbox set claimed_until = now() + interval '5 minutes', attempts = attempts + 1
    where id in (
      select id from public.email_outbox
      where done_at is null and send_after <= now() and (claimed_until is null or claimed_until < now()) and attempts < ${MAX_ATTEMPTS}
      order by send_after
      limit ${PER_RUN}
      for update skip locked
    )
    returning id::int as id, automation, profile_id as "profileId", ticket_id::int as "ticketId",
              notification_id::int as "notificationId", update_post_id as "updatePostId", session_id as "sessionId", incident_id as "incidentId",
              about_profile_id as "aboutProfileId", to_everyone as "toEveryone", attempts,
              alert, task_id as "taskId", task_comment_id as "taskCommentId", inbox_thread_id as "threadId", report_id as "reportId",
              discussion_post_id as "discussionPostId", discussion_comment_id as "discussionCommentId", guest_id as "guestId"
  `;
  const result = { sent: 0, dropped: 0, failed: 0 };
  for (const row of rows) {
    try {
      const email = await prepare(db, row, args.origin);
      if (email) await sendAutomation(db, { token: args.token, origin: args.origin, key: row.automation, ...email });
      await finish(db, row.id);
      result[email ? "sent" : "dropped"]++;
    } catch (cause) {
      if (cause instanceof PostmarkError && cause.status === 422) {
        await finish(db, row.id);
        result.failed++;
        continue;
      }
      const error = (cause instanceof Error ? cause.message : String(cause)).slice(0, 500);
      await db`
        update public.email_outbox
        set last_error = ${error}, claimed_until = null,
            send_after = now() + make_interval(mins => ${retryDelayMinutes(row.attempts)})
        where id = ${row.id}
      `;
      result.failed++;
    }
  }
  return result;
}
