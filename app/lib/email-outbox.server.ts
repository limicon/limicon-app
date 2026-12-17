/**
 * Queues automated emails and sends the ones due, from the every-minute cron (workers/app.ts).
 * Tickets and notifications queue themselves through database triggers; the rest are queued here
 * by the code where they happen. Each email's fields are filled in when it's sent, from the
 * database as it is then, so a member who changed their Settings or read the notification in the
 * meantime isn't emailed.
 */
import { sendAutomation } from "./automations.server";
import { notificationPath } from "./community";
import { TEAM_EMAIL } from "./contact";
import type { Db } from "./db.server";
import { PostmarkError, type PostmarkStream } from "./postmark.server";
import { choiceForNotification, firstNameOrThere, MAX_ATTEMPTS, retryDelayMinutes, wantsEmail } from "./email-outbox";

/** The most emails one cron run sends, well inside a Worker's limit on outgoing requests. */
const PER_RUN = 40;

const personName = (alias: string) =>
  `coalesce(nullif(trim(concat_ws(' ', ${alias}.first_name, ${alias}.last_name)), ''), 'A member')`;

/**
 * Emails a new Updates post to the members who can open Updates, that is this Limicon's ticket
 * holders and role holders, but its author: those who chose "A new post on Updates" in Settings, or
 * with `everyone`, all of them, for notices everyone needs (docs/feature-updates.md#emailing-a-post).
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
}

type OutboxRow = {
  id: number;
  automation: string;
  profileId: string | null;
  ticketId: number | null;
  notificationId: number | null;
  updatePostId: string | null;
  sessionId: string | null;
  aboutProfileId: string | null;
  toEveryone: boolean;
  attempts: number;
};

type Prepared = { to: string; profileId: string | null; values: Record<string, string>; stream?: PostmarkStream };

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
    return {
      to: TEAM_EMAIL,
      profileId: null,
      values: { host: about.host, "session title": about.title, "form link": `${origin}/admin/forms/submissions/host` },
    };
  }

  if (!row.profileId) return null;
  const to = await recipient(db, row.profileId);
  if (!to) return null;
  const base = { to: to.email!, profileId: row.profileId };
  const firstName = firstNameOrThere(to.firstName);

  switch (row.automation) {
    case "ticket_confirmation":
    case "comp_ticket": {
      const [ticket] = await db<{ year: number }[]>`
        select e.year from public.tickets t join public.editions e on e.id = t.edition_id
        where t.id = ${row.ticketId} and t.status in ('paid', 'comp')
      `;
      if (!ticket) return null;
      return { ...base, values: { "first name": firstName, year: String(ticket.year), "members link": `${origin}/members` } };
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
          where: n.place === "updates" ? "Updates" : "Community",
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

/**
 * Sends the queued emails that are due, through Postmark. A sent or no-longer-wanted email leaves
 * the queue, and so does one Postmark refuses for its address, such as one that unsubscribed, which
 * the automation's tracking shows. Any other failure waits longer each try, up to MAX_ATTEMPTS.
 */
export async function sendDueEmails(db: Db, args: { token: string; origin: string }): Promise<{ sent: number; dropped: number; failed: number }> {
  const rows = await db<OutboxRow[]>`
    update public.email_outbox set claimed_until = now() + interval '5 minutes', attempts = attempts + 1
    where id in (
      select id from public.email_outbox
      where send_after <= now() and (claimed_until is null or claimed_until < now()) and attempts < ${MAX_ATTEMPTS}
      order by send_after
      limit ${PER_RUN}
      for update skip locked
    )
    returning id::int as id, automation, profile_id as "profileId", ticket_id::int as "ticketId",
              notification_id::int as "notificationId", update_post_id as "updatePostId", session_id as "sessionId",
              about_profile_id as "aboutProfileId", to_everyone as "toEveryone", attempts
  `;
  const result = { sent: 0, dropped: 0, failed: 0 };
  for (const row of rows) {
    try {
      const email = await prepare(db, row, args.origin);
      if (email) await sendAutomation(db, { token: args.token, origin: args.origin, key: row.automation, ...email });
      await db`delete from public.email_outbox where id = ${row.id}`;
      result[email ? "sent" : "dropped"]++;
    } catch (cause) {
      if (cause instanceof PostmarkError && cause.status === 422) {
        await db`delete from public.email_outbox where id = ${row.id}`;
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
