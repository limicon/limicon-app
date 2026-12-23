/**
 * Each role holder's choice of console emails, and queuing them (docs/feature-admin-console.md →
 * Settings). Code where something happens calls `queueAlert`; the cron finds what's due by the
 * clock. Whether someone still wants an email, and may still see what it's about, is checked again
 * when it's sent (app/lib/email-outbox.server.ts).
 */
import { ADMIN_ALERTS, type AlertKey, type AlertSettings } from "./admin-alerts";
import { ADMIN_ROLE, type Privilege } from "./admin-roles";
import { isResponsible } from "./task-people.server";
import type { Db } from "./db.server";
import { isValidTimeZone } from "./zoned-time";

export async function getAlertSettings(db: Db, profileId: string): Promise<AlertSettings> {
  const [row] = await db<AlertSettings[]>`
    select scheduled, alerts, times from public.admin_email_settings where profile_id = ${profileId}
  `;
  return row ?? { scheduled: false, alerts: [], times: [] };
}

/** Saves someone's own choices. `zone` is where their times are, unless their profile has one. */
export async function saveAlertSettings(db: Db, profileId: string, settings: AlertSettings, zone: string): Promise<void> {
  if (!isValidTimeZone(zone)) throw new Error("Unknown time zone");
  await db`
    insert into public.admin_email_settings (profile_id, scheduled, alerts, times, time_zone)
    values (${profileId}, ${settings.scheduled}, ${settings.alerts}::text[], ${settings.times}::smallint[], ${zone})
    on conflict (profile_id) do update set
      scheduled = excluded.scheduled, alerts = excluded.alerts, times = excluded.times, time_zone = excluded.time_zone,
      last_update_at = now(), updated_at = now()
  `;
}

/** Whether `p`'s roles and teams cover the alert, as SQL. */
function mayHear(db: Db, alert: AlertKey) {
  const needs: readonly Privilege[] = ADMIN_ALERTS.find((a) => a.key === alert)!.needs;
  const anyRole = needs.length === 0;
  // The Admin role has everything but what belongs to the Organizing Team.
  const adminsToo = needs.some((n) => n !== "organizing");
  return db`exists (
    select 1 from public.admin_permissions a join public.admin_roles r on r.key = a.permission
    where a.profile_id = p.id and (
      ${anyRole} or (${adminsToo} and r.key = ${ADMIN_ROLE}) or (${needs.includes("organizing")} and 'organizing' = any (a.teams))
      or r.privileges && ${needs.filter((n) => n !== "admin" && n !== "organizing")}::text[]
    )
  )`;
}

/** Whether someone wants this alert as it happens, and their roles still cover it. */
export async function stillWants(db: Db, profileId: string, alert: AlertKey): Promise<boolean> {
  const rows = await db`
    select 1 from public.admin_email_settings s join public.profiles p on p.id = s.profile_id
    where p.id = ${profileId} and p.deactivated_at is null and not s.scheduled and ${alert} = any (s.alerts) and ${mayHear(db, alert)}
  `;
  return rows.length > 0;
}

type About = { taskId?: string; taskCommentId?: string; threadId?: string; reportId?: string; incidentId?: string; sessionId?: string; discussionPostId?: string; discussionCommentId?: string };

/**
 * Queues an alert to everyone who asked for it, or those of them in `to`, but never to `actor`, who
 * did it. `event` names what happened, so the same event queues once for each person; alerts that
 * share `once` count as the same event. `waitMinutes` gives them time to see it in the console first.
 * The lock skips anyone whose account is being deleted, as in `notifyAdmins` (community.server.ts).
 */
export async function queueAlert(db: Db, alert: AlertKey, args: { event: string; once?: string; actor: string | null; to?: string[]; waitMinutes?: number } & About): Promise<void> {
  if (args.to && args.to.length === 0) return;
  await db`
    insert into public.email_outbox (automation, alert, profile_id, about_profile_id, task_id, task_comment_id, inbox_thread_id, report_id, incident_id, session_id, discussion_post_id, discussion_comment_id, send_after, dedupe)
    select 'admin_alert', ${alert}, p.id, ${args.actor}::uuid, ${args.taskId ?? null}::uuid, ${args.taskCommentId ?? null}::uuid, ${args.threadId ?? null}::uuid,
           ${args.reportId ?? null}::uuid, ${args.incidentId ?? null}::uuid, ${args.sessionId ?? null}::uuid,
           ${args.discussionPostId ?? null}::uuid, ${args.discussionCommentId ?? null}::uuid,
           now() + make_interval(mins => ${args.waitMinutes ?? 0}), ${`${args.once ?? alert}:${args.event}:`} || p.id
    from public.admin_email_settings s join public.profiles p on p.id = s.profile_id
    where not s.scheduled and ${alert} = any (s.alerts) and p.deactivated_at is null
      and p.id is distinct from ${args.actor}::uuid
      and ${args.to ? db`p.id = any (${args.to}::uuid[])` : db`true`}
      and ${mayHear(db, alert)}
    for key share of p
    on conflict (dedupe) do nothing
  `;
}

/** Queues the emails due by the clock: tasks due today, from 9:00 to noon, and scheduled updates. Runs every minute. */
export async function queueTimedAlerts(db: Db): Promise<void> {
  await db`
    insert into public.email_outbox (automation, alert, profile_id, task_id, dedupe)
    select 'admin_alert', 'task_due', p.id, t.id, 'task_due:' || t.id || ':' || t.due_on || ':' || p.id
    from public.admin_email_settings s
    join public.profiles p on p.id = s.profile_id
    cross join lateral (select now() at time zone coalesce(p.time_zone, s.time_zone) as at) local
    join public.admin_tasks t on ${isResponsible(db, db`p.id`)}
    where not s.scheduled and 'task_due' = any (s.alerts) and p.deactivated_at is null
      and t.completed_at is null and t.due_on = local.at::date and local.at::time >= '09:00' and local.at::time < '12:00'
    on conflict (dedupe) do nothing
  `;
  // Moving last_update_at claims the time, so each is one email however often the cron looks. A time
  // missed by over two hours, as while the cron was down, waits for the next. Yesterday's are looked
  // at too, for one just before midnight.
  await db`
    with due as (
      update public.admin_email_settings s set previous_update_at = s.last_update_at, last_update_at = now()
      from public.profiles p
      cross join lateral (select coalesce(p.time_zone, z.time_zone) as zone from public.admin_email_settings z where z.profile_id = p.id) l
      where p.id = s.profile_id and s.scheduled and p.deactivated_at is null and exists (
        select 1 from unnest(s.times) as t (minutes), generate_series(0, 1) as back (days)
        cross join lateral (
          select (((now() at time zone l.zone)::date - back.days) + make_interval(mins => t.minutes)) at time zone l.zone as at
        ) slot
        where slot.at <= now() and slot.at > s.last_update_at and slot.at > now() - interval '2 hours'
      )
      returning s.profile_id, s.last_update_at
    )
    insert into public.email_outbox (automation, profile_id, dedupe)
    select 'admin_update', profile_id, 'admin_update:' || profile_id || ':' || extract(epoch from last_update_at) from due
    on conflict (dedupe) do nothing
  `;
}
