import type { Db } from "./db.server";
import type { TrackingUpdate } from "./email-tracking";

/**
 * Keeps what one of Postmark's tracking posts reported (app/lib/email-tracking.ts). An event about
 * an email the app has no record of, such as the inbox's, is dropped. A post that arrives twice is
 * kept once. Turning off a Settings choice touches only `email_notify` and `email_notifications`.
 */
export async function recordTracking(db: Db, update: TrackingUpdate): Promise<void> {
  const [send] = update.messageId
    ? await db<{ id: number; campaignId: string | null }[]>`
        select id::int as id, campaign_id as "campaignId" from public.email_sends where message_id = ${update.messageId}
      `
    : [];
  if (update.event && send) {
    await db`
      insert into public.email_events (send_id, kind, link, at)
      values (${send.id}, ${update.event.kind}, ${update.event.link}, ${update.event.at})
      on conflict do nothing
    `;
  }
  if (update.list?.action === "remove") {
    await db`
      insert into public.email_unsubscribes (email, stream, reason, campaign_id)
      values (${update.list.email}, ${update.list.stream}, ${update.list.reason}, ${send?.campaignId ?? null})
      on conflict (email, stream) do update set reason = excluded.reason, campaign_id = coalesce(excluded.campaign_id, public.email_unsubscribes.campaign_id), at = now()
    `;
  } else if (update.list?.action === "restore") {
    await db`delete from public.email_unsubscribes where email = ${update.list.email} and stream = ${update.list.stream}`;
  }
  if (update.turnOff) {
    await db`
      update public.profiles p
      set ${update.turnOff.choice === "notifications" ? db`email_notifications = false` : db`email_notify = array_remove(p.email_notify, 'update_post')`}
      from auth.users u
      where u.id = p.id and lower(u.email) = ${update.turnOff.email}
    `;
  }
}
