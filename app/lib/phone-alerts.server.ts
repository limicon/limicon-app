/**
 * Phone alerts about Discussions (docs/feature-admin-console.md → Phone alerts): the phones and
 * computers people turned them on for, queuing an alert to each, and sending them. They're queued
 * with the post or comment, sent as soon as it's saved, and tried again by the every-minute cron.
 * They need nothing from the email settings, and no email is involved.
 */
import { ADMIN_ROLE } from "./admin-roles";
import { TEAM_EMAIL } from "./contact";
import type { Db } from "./db.server";
import { excerpt } from "./excerpt";
import { readPushKey, sendPush, type PushResult, type PushTarget } from "./web-push.server";

/** The most alerts one run sends, within a Worker's limit on outgoing requests. */
const PER_RUN = 40;
/** Tries before an alert is given up, a minute apart. */
const MAX_TRIES = 5;

/** Turns alerts on for a browser. One that someone else had them on in becomes the viewer's. */
export async function saveDevice(db: Db, viewer: { userId: string; sessionId: string }, target: PushTarget): Promise<void> {
  // Alerts still waiting for whoever had it before go with the old row.
  await db`delete from public.phone_alert_devices where endpoint = ${target.endpoint} and profile_id <> ${viewer.userId}`;
  await db`
    insert into public.phone_alert_devices (profile_id, session_id, endpoint, p256dh, auth)
    values (${viewer.userId}, ${viewer.sessionId}, ${target.endpoint}, ${target.p256dh}, ${target.auth})
    on conflict (endpoint) do update set session_id = excluded.session_id, p256dh = excluded.p256dh, auth = excluded.auth
  `;
}

/** Whether the viewer has alerts on in this browser. Ties them to its sign-in now, so they go on after signing out and in again. */
export async function keepDevice(db: Db, viewer: { userId: string; sessionId: string }, endpoint: string): Promise<boolean> {
  const rows = await db`
    update public.phone_alert_devices set session_id = ${viewer.sessionId} where endpoint = ${endpoint} and profile_id = ${viewer.userId} returning id
  `;
  return rows.length > 0;
}

export async function removeDevice(db: Db, userId: string, endpoint: string): Promise<void> {
  await db`delete from public.phone_alert_devices where endpoint = ${endpoint} and profile_id = ${userId}`;
}

/** Queues an alert about a post or comment to every device of those in `tagged`, `answered` and `others`, for the closest of those. */
export async function queuePhoneAlerts(
  db: Db,
  args: { actor: string; postId: string; commentId: string | null; tagged: string[]; answered: string | null; others: string[] },
): Promise<void> {
  const to = [...new Set([...args.tagged, ...(args.answered ? [args.answered] : []), ...args.others])];
  if (!to.length) return;
  await db`
    insert into public.phone_alerts (device_id, post_id, comment_id, reason)
    select d.id, ${args.postId}, ${args.commentId}::uuid,
           case when d.profile_id = any (${args.tagged}::uuid[]) then 'tagged' when d.profile_id = ${args.answered}::uuid then 'answered' else 'any' end
    from public.phone_alert_devices d
    where d.profile_id = any (${to}::uuid[]) and d.profile_id <> ${args.actor}
    on conflict do nothing
  `;
}

type Due = PushTarget & {
  id: number; deviceId: string; postId: string; reason: "tagged" | "answered" | "any"; attempts: number;
  actor: string; body: string; itemId: string; commented: boolean; wanted: boolean;
};

const DID = { tagged: "tagged you", answered: "answered you" } as const;

/** What the phone shows, and the page a tap opens. An item's later alert replaces its earlier one. */
const messageFor = (row: Due) => JSON.stringify({
  title: `${row.actor} ${row.reason === "any" ? (row.commented ? "commented" : "posted") : DID[row.reason]} in Discussions`,
  body: row.body ? excerpt(row.body) : "A picture",
  path: `/admin/discussions?post=${row.postId}`,
  tag: row.itemId,
});

/**
 * Sends the alerts that are due. Who may have each is checked again here: one is dropped when its
 * reader has seen the item, ignores the post without being tagged, left the Organizing Team, was
 * deactivated, or signed out on that device. A browser whose push service says it's gone is forgotten.
 */
export async function sendDuePhoneAlerts(db: Db, secret: string): Promise<Record<PushResult | "dropped", number>> {
  const result = { sent: 0, gone: 0, refused: 0, retry: 0, dropped: 0 };
  const rows = await db<Due[]>`
    with claimed as (
      update public.phone_alerts set claimed_until = now() + interval '2 minutes', attempts = attempts + 1
      where id in (
        select id from public.phone_alerts where send_after <= now() and (claimed_until is null or claimed_until < now())
        order by send_after limit ${PER_RUN} for update skip locked
      )
      returning *
    )
    select q.id::int as id, q.device_id as "deviceId", q.post_id as "postId", q.reason, q.attempts, d.endpoint, d.p256dh, d.auth,
           coalesce(nullif(trim(concat_ws(' ', a.first_name, a.last_name)), ''), 'Someone') as actor,
           coalesce(c.body, p.body) as body, coalesce(c.id, p.id) as "itemId", c.id is not null as commented,
           r.deactivated_at is null and q.attempts <= ${MAX_TRIES} and q.created_at > now() - interval '1 day'
             and coalesce(dr.seen_at < coalesce(c.created_at, p.created_at), true)
             and (not coalesce(dr.ignored, false) or coalesce(c.mentions, p.mentions) @> jsonb_build_array(jsonb_build_object('id', d.profile_id)))
             and exists (select 1 from auth.sessions s where s.id = d.session_id and s.user_id = d.profile_id)
             and exists (select 1 from public.admin_permissions t where t.profile_id = d.profile_id and t.permission = ${ADMIN_ROLE} and 'organizing' = any (t.teams)) as wanted
    from claimed q
    join public.phone_alert_devices d on d.id = q.device_id
    join public.profiles r on r.id = d.profile_id
    join public.discussion_posts p on p.id = q.post_id
    left join public.discussion_comments c on c.id = q.comment_id
    left join public.profiles a on a.id = case when c.id is null then p.author_id else c.author_id end
    left join public.discussion_reads dr on dr.post_id = p.id and dr.profile_id = d.profile_id
    order by q.id
  `;
  if (!rows.length) return result;
  const key = await readPushKey(secret);
  const outcomes = await Promise.all(rows.map(async (row) => ({ row, outcome: row.wanted ? await sendPush(key, row, messageFor(row), TEAM_EMAIL) : ("dropped" as const) })));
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
  if (done.length) await db`delete from public.phone_alerts where id = any (${done}::bigint[])`;
  if (again.length) await db`update public.phone_alerts set claimed_until = null, send_after = now() + interval '1 minute' where id = any (${again}::bigint[])`;
  return result;
}

/** Sends a test alert to the viewer's own device. */
export async function sendTestAlert(db: Db, userId: string, endpoint: string, secret: string): Promise<PushResult> {
  const [device] = await db<PushTarget[]>`select endpoint, p256dh, auth from public.phone_alert_devices where endpoint = ${endpoint} and profile_id = ${userId}`;
  if (!device) return "gone";
  const message = { title: "Phone alerts are working", body: "You'll hear about new posts and comments in Discussions.", path: "/admin/discussions", tag: "test" };
  const result = await sendPush(await readPushKey(secret), device, JSON.stringify(message), TEAM_EMAIL);
  if (result === "gone") await removeDevice(db, userId, endpoint);
  return result;
}
