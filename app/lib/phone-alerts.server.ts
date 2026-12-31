/**
 * The phones and computers people turned notifications on for (docs/feature-phone-app.md), and
 * queuing a new Announcements post to them. Members' other notifications queue themselves through a
 * database trigger, and the console's in admin-alerts.server.ts; phone-alerts-send.server.ts sends
 * them all.
 */
import { TEAM_EMAIL } from "./contact";
import type { Db } from "./db.server";
import { readPushKey, sendPush, type PushResult, type PushTarget } from "./web-push.server";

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

/**
 * Queues a new Announcements post to the devices of everyone who can open Announcements and wants to hear of
 * one, except its author. The lock skips a device being turned off at that moment.
 */
export async function queueUpdatePostPhones(db: Db, args: { postId: string; editionId: number | null; authorId: string }): Promise<void> {
  await db`
    insert into public.phone_alerts (device_id, update_post_id, dedupe)
    select d.id, ${args.postId}::uuid, ${`update_post:${args.postId}`}
    from public.phone_alert_devices d join public.profiles p on p.id = d.profile_id
    where p.id <> ${args.authorId} and p.deactivated_at is null and 'update_post' = any (p.phone_notify)
      and (exists (select 1 from public.tickets t where t.profile_id = p.id and t.edition_id = ${args.editionId ?? -1} and t.status in ('paid', 'comp'))
        or exists (select 1 from public.admin_permissions a where a.profile_id = p.id))
    for key share of d
    on conflict (device_id, dedupe) do nothing
  `;
}

/** Sends a test notification to the viewer's own device. */
export async function sendTestAlert(db: Db, userId: string, endpoint: string, secret: string): Promise<PushResult> {
  const [device] = await db<PushTarget[]>`select endpoint, p256dh, auth from public.phone_alert_devices where endpoint = ${endpoint} and profile_id = ${userId}`;
  if (!device) return "gone";
  const message = { title: "Notifications are working", body: "You'll hear about what you ticked under Phone in Settings.", path: "/app", tag: "test" };
  const result = await sendPush(await readPushKey(secret), device, JSON.stringify(message), TEAM_EMAIL);
  if (result === "gone") await removeDevice(db, userId, endpoint);
  return result;
}
