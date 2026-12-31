/**
 * Sends the phone notifications waiting in `phone_alerts` (docs/feature-phone-app.md): right after
 * the form post that queued them, and again from the every-minute cron. What each says is read as
 * it's sent, so one that's been read, deleted or turned off in the meantime isn't sent.
 */
import { alertWords, type AlertRow } from "./admin-alert-email.server";
import { notificationPath } from "./community";
import { TEAM_EMAIL } from "./contact";
import type { Db } from "./db.server";
import { excerpt } from "./excerpt";
import { readPushKey, sendPush, type PushResult, type PushTarget } from "./web-push.server";

/** The most alerts one run sends, within a Worker's limit on outgoing requests. */
const PER_RUN = 40;
/** Tries before an alert is given up, a minute apart. */
const MAX_TRIES = 5;

type Due = PushTarget & AlertRow & { id: number; deviceId: string; dedupe: string | null; notificationId: number | null; updatePostId: string | null; able: boolean };

/** What the phone shows, and the page a tap opens. */
type Words = { title: string; body: string; path: string };

const DID: Record<string, (place: string) => string> = {
  mention: (place) => `mentioned you in ${place}`,
  everyone: (place) => `tagged everyone in ${place}`,
  reply: () => "replied to your comment",
  comment: () => "commented on your post",
};

/** What members' own notifications and new Announcements posts say, by alert id, for those still unread and still wanted. */
async function memberWords(db: Db, ids: number[]): Promise<Map<number, Words>> {
  const words = new Map<number, Words>();
  if (!ids.length) return words;
  const told = await db<{ id: number; kind: string; person: string; place: "community" | "updates"; postId: string | null; commentId: string | null; body: string }[]>`
    select q.id::int as id, n.kind, coalesce(nullif(trim(concat_ws(' ', a.first_name, a.last_name)), ''), 'A member') as person,
           case when n.update_post_id is not null then 'updates' else 'community' end as place,
           coalesce(n.post_id, n.update_post_id) as "postId", coalesce(n.comment_id, n.update_comment_id) as "commentId",
           coalesce(c.body, uc.body, p.body, up.title, '') as body
    from public.phone_alerts q
    join public.phone_alert_devices d on d.id = q.device_id
    join public.profiles r on r.id = d.profile_id
    join public.notifications n on n.id = q.notification_id
    left join public.profiles a on a.id = n.actor_id
    left join public.community_posts p on p.id = n.post_id
    left join public.community_comments c on c.id = n.comment_id
    left join public.update_posts up on up.id = n.update_post_id
    left join public.update_comments uc on uc.id = n.update_comment_id
    where q.id = any (${ids}::bigint[]) and n.read_at is null and n.kind = any (r.phone_notify)
  `;
  for (const n of told) {
    const did = DID[n.kind]?.(n.place === "updates" ? "Announcements" : "Community Discussions");
    if (did) words.set(n.id, { title: `${n.person} ${did}`, body: excerpt(n.body) || "A picture", path: notificationPath(n) });
  }
  const posts = await db<{ id: number; postId: string; title: string }[]>`
    select q.id::int as id, u.id as "postId", u.title
    from public.phone_alerts q
    join public.phone_alert_devices d on d.id = q.device_id
    join public.profiles r on r.id = d.profile_id
    join public.update_posts u on u.id = q.update_post_id
    where q.id = any (${ids}::bigint[]) and 'update_post' = any (r.phone_notify)
  `;
  for (const p of posts) words.set(p.id, { title: "New post in Announcements", body: p.title, path: notificationPath({ place: "updates", postId: p.postId, commentId: null }) });
  return words;
}

/**
 * Sends the alerts that are due. One is dropped when its reader no longer wants or may see it, has
 * read it, was deactivated, or signed out on that device. A browser whose push service says it's
 * gone is forgotten.
 */
export async function sendDuePhoneAlerts(db: Db, secret: string): Promise<Record<PushResult | "dropped", number>> {
  const result = { sent: 0, gone: 0, refused: 0, retry: 0, dropped: 0 };
  const rows = await db<Due[]>`
    with claimed as (
      update public.phone_alerts set claimed_until = now() + interval '2 minutes', attempts = attempts + 1
      where id in (
        select id from public.phone_alerts where done_at is null and send_after <= now() and (claimed_until is null or claimed_until < now())
        order by send_after limit ${PER_RUN} for update skip locked
      )
      returning *
    )
    select q.id::int as id, q.device_id as "deviceId", d.profile_id as "profileId", d.endpoint, d.p256dh, d.auth, q.dedupe,
           q.notification_id::int as "notificationId", q.update_post_id as "updatePostId",
           q.alert, q.about_profile_id as "aboutProfileId", q.task_id as "taskId", q.task_comment_id as "taskCommentId", q.inbox_thread_id as "threadId",
           q.report_id as "reportId", q.incident_id as "incidentId", q.session_id as "sessionId", q.ticket_id::int as "ticketId",
           q.post_id as "discussionPostId", q.comment_id as "discussionCommentId",
           r.deactivated_at is null and q.attempts <= ${MAX_TRIES} and q.created_at > now() - interval '1 day'
             and exists (select 1 from auth.sessions s where s.id = d.session_id and s.user_id = d.profile_id) as able
    from claimed q
    join public.phone_alert_devices d on d.id = q.device_id
    join public.profiles r on r.id = d.profile_id
    order by q.id
  `;
  if (!rows.length) return result;

  const able = rows.filter((row) => row.able);
  const words = await memberWords(db, able.filter((row) => !row.alert).map((row) => row.id));
  // One at a time: a Worker holds only a few database connections at once. Someone's phone and
  // laptop hear the same thing, so it's read once.
  const read = new Map<string, Words | null>();
  for (const row of able.filter((r) => r.alert)) {
    const same = `${row.profileId}:${row.dedupe}`;
    if (!read.has(same)) {
      const said = await alertWords(db, row, "phone");
      read.set(same, said && { title: said.what, body: said.details, path: said.path });
    }
    const said = read.get(same);
    if (said) words.set(row.id, said);
  }

  const key = await readPushKey(secret);
  const outcomes = await Promise.all(rows.map(async (row) => {
    const said = words.get(row.id);
    // A later alert about the same thing replaces the earlier one on the phone.
    return { row, outcome: said ? await sendPush(key, row, JSON.stringify({ ...said, tag: row.dedupe }), TEAM_EMAIL) : ("dropped" as const) };
  }));
  const gone: string[] = [];
  const done: number[] = [];
  const again: number[] = [];
  for (const { row, outcome } of outcomes) {
    result[outcome]++;
    if (outcome === "gone") gone.push(row.deviceId);
    else if (outcome === "retry") again.push(row.id);
    else done.push(row.id);
  }
  if (gone.length) await db`delete from public.phone_alert_devices where id = any (${gone}::uuid[])`;
  if (done.length) {
    // The cron looks for tasks due today all morning, so those rows stay, to be found already sent.
    await db`update public.phone_alerts set done_at = now() where id = any (${done}::bigint[]) and alert = 'task_due'`;
    await db`delete from public.phone_alerts where id = any (${done}::bigint[]) and done_at is null`;
  }
  if (again.length) await db`update public.phone_alerts set claimed_until = null, send_after = now() + interval '1 minute' where id = any (${again}::bigint[])`;
  return result;
}
