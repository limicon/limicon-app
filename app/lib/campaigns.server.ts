/**
 * Campaigns in the database: who each group holds, templates, sending through Postmark, and what
 * Postmark reported back. Callers check the viewer has the `admin` or `email` privilege.
 */
import type { Fragment } from "postgres";

import { AUDIENCES, campaignMessage, chunk, type Audience, type EmailStats, type Recipient } from "./campaigns";
import type { Db } from "./db.server";
import { BATCH_MAX, sendBatch, type BatchResult } from "./postmark.server";
import type { RichDoc } from "./rich-text";
import { CAMPAIGN_STREAM } from "./email-tracking";

const json = (db: Pick<Db, "json">, doc: RichDoc) => db.json(doc as Parameters<Db["json"]>[0]);

/**
 * The people in a group, once per address (lowercased), leaving out deactivated accounts and
 * addresses that unsubscribed. `editionId` is the current Limicon, for the groups tied to it.
 */
export async function audienceRecipients(db: Db, audience: Audience, editionId: number | null): Promise<Recipient[]> {
  const people = (where: Fragment) => db<Recipient[]>`
    select distinct on (lower(u.email)) lower(u.email) as email, p.id as "profileId", nullif(trim(p.first_name), '') as "firstName"
    from public.profiles p join auth.users u on u.id = p.id
    where p.deactivated_at is null and u.email is not null and u.email <> ''
      and not exists (select 1 from public.email_unsubscribes x where x.email = lower(u.email) and x.stream = ${CAMPAIGN_STREAM})
      and ${where}
    order by lower(u.email), p.created_at
  `;
  const edition = editionId ?? -1;
  switch (audience) {
    case "ticket_holders":
      return people(db`exists (select 1 from public.tickets t where t.profile_id = p.id and t.edition_id = ${edition} and t.status in ('paid', 'comp'))`);
    case "hosts":
      return people(db`exists (
        select 1 from public.session_hosts h join public.sessions s on s.id = h.session_id
        where h.profile_id = p.id and s.edition_id = ${edition} and s.published)`);
    case "past_attendees":
      return people(db`exists (select 1 from public.tickets t where t.profile_id = p.id and t.edition_id <> ${edition} and t.status in ('paid', 'comp'))
        and not exists (select 1 from public.tickets t where t.profile_id = p.id and t.edition_id = ${edition} and t.status in ('paid', 'comp'))`);
    case "members":
      return people(db`true`);
    case "team":
      return people(db`exists (select 1 from public.admin_permissions a where a.profile_id = p.id)`);
    case "mailing_list":
      return db<Recipient[]>`
        select c.email, p.id as "profileId", coalesce(nullif(trim(p.first_name), ''), nullif(split_part(trim(c.name), ' ', 1), '')) as "firstName"
        from public.contacts c
        left join auth.users u on lower(u.email) = c.email
        left join public.profiles p on p.id = u.id
        where not exists (select 1 from public.email_unsubscribes x where x.email = c.email and x.stream = ${CAMPAIGN_STREAM})
          and (p.id is null or p.deactivated_at is null)
        order by c.email
      `;
  }
}

/** How many people each group holds now. */
export async function audienceCounts(db: Db, editionId: number | null): Promise<Record<Audience, number>> {
  const counts = await Promise.all(AUDIENCES.map(async (a) => [a.key, (await audienceRecipients(db, a.key, editionId)).length] as const));
  return Object.fromEntries(counts) as Record<Audience, number>;
}

// ---- Templates ------------------------------------------------------------------------------

export type CampaignTemplate = { id: string; name: string; subject: string; body: RichDoc; canUpdate: boolean };
type TemplateUser = { userId: string; isAdmin: boolean };

export async function listCampaignTemplates(db: Db, { userId, isAdmin }: TemplateUser): Promise<CampaignTemplate[]> {
  return db<CampaignTemplate[]>`
    select id, name, subject, body, (${isAdmin} or author_id is not distinct from ${userId}::uuid) as "canUpdate"
    from public.campaign_templates
    order by lower(name)
  `;
}

/** Saves a new template. Returns its id, or null when another has that name, in any case. */
export async function createCampaignTemplate(db: Db, args: { userId: string; name: string; subject: string; body: RichDoc }): Promise<string | null> {
  const [row] = await db<{ id: string }[]>`
    insert into public.campaign_templates (author_id, name, subject, body)
    values (${args.userId}, ${args.name}, ${args.subject}, ${json(db, args.body)})
    on conflict (lower(name)) do nothing
    returning id
  `;
  return row?.id ?? null;
}

/** Overwrites a template's subject and body: the viewer's own, or anyone's for an admin. The Archive keeps the old version. */
export async function updateCampaignTemplate(db: Db, id: string, args: TemplateUser & { subject: string; body: RichDoc }): Promise<boolean> {
  const rows = await db`
    update public.campaign_templates set subject = ${args.subject}, body = ${json(db, args.body)}, updated_at = now()
    where id = ${id} and (${args.isAdmin} or author_id = ${args.userId})
    returning id
  `;
  return rows.length > 0;
}

/** Deletes a template, which the Archive keeps. Callers check it's an admin. */
export async function deleteCampaignTemplate(db: Db, id: string): Promise<boolean> {
  return (await db`delete from public.campaign_templates where id = ${id} returning id`).length > 0;
}

// ---- Sending ----------------------------------------------------------------------------------

export type SendCampaign = {
  id: string;
  audience: Audience;
  audienceLabel: string;
  because: string;
  templateId: string | null;
  subject: string;
  body: RichDoc;
  sentBy: string;
  origin: string;
};

/**
 * Records a campaign and sends it to everyone in its group, through Postmark's batch API, keeping a
 * row per person with Postmark's id for their email so its reports can be matched. `id` comes from
 * the page it was written on, so a second post of the same page sends nothing: answers null then.
 */
export async function sendCampaign(
  db: Db,
  token: string,
  campaign: SendCampaign,
  recipients: Recipient[],
  send: typeof sendBatch = sendBatch,
): Promise<{ sent: number; failed: number } | null> {
  const [created] = await db`
    insert into public.email_campaigns (id, audience, audience_label, template_id, subject, body, sent_by)
    values (${campaign.id}, ${campaign.audience}, ${campaign.audienceLabel},
            (select id from public.campaign_templates where id = ${campaign.templateId}::uuid),
            ${campaign.subject}, ${json(db, campaign.body)}, ${campaign.sentBy})
    on conflict (id) do nothing
    returning id
  `;
  if (!created) return null;

  let sent = 0;
  let failed = 0;
  for (const group of chunk(recipients, BATCH_MAX)) {
    let results: BatchResult[];
    try {
      results = await send(token, CAMPAIGN_STREAM, group.map((r) => campaignMessage({ ...campaign, campaignId: campaign.id }, r)), { track: true });
    } catch (error) {
      // The whole call failed: nobody in this group got it.
      const reason = error instanceof Error ? error.message : String(error);
      results = group.map(() => ({ ErrorCode: -1, Message: reason }));
    }
    const rows = group.map((r, i) => {
      const result = results[i];
      const ok = result?.ErrorCode === 0 && result.MessageID;
      if (ok) sent++;
      else failed++;
      return {
        message_id: ok ? result.MessageID! : null,
        campaign_id: campaign.id,
        email: r.email,
        profile_id: r.profileId,
        error: ok ? null : (result?.Message ?? "No answer from Postmark").slice(0, 500),
      };
    });
    await db`insert into public.email_sends ${db(rows, "message_id", "campaign_id", "email", "profile_id", "error")}`;
  }
  await db`update public.email_campaigns set recipients = ${sent + failed}, failed = ${failed} where id = ${campaign.id}`;
  return { sent, failed };
}

// ---- Tracking ---------------------------------------------------------------------------------

/** Counts of what Postmark reported, from the sends `where` picks. */
export async function emailStats(db: Db, where: Fragment): Promise<EmailStats> {
  const [row] = await db<EmailStats[]>`
    select
      count(s.message_id)::int as sent,
      count(*) filter (where s.message_id is null)::int as failed,
      count(*) filter (where exists (select 1 from public.email_events e where e.send_id = s.id and e.kind = 'delivery'))::int as delivered,
      count(*) filter (where exists (select 1 from public.email_events e where e.send_id = s.id and e.kind in ('open', 'click')))::int as opened,
      count(*) filter (where exists (select 1 from public.email_events e where e.send_id = s.id and e.kind = 'click'))::int as clicked,
      count(*) filter (where exists (select 1 from public.email_events e where e.send_id = s.id and e.kind = 'bounce'))::int as bounced,
      count(*) filter (where exists (select 1 from public.email_events e where e.send_id = s.id and e.kind = 'spam'))::int as spam,
      count(*) filter (where exists (select 1 from public.email_events e where e.send_id = s.id and e.kind = 'unsubscribe'))::int as unsubscribed
    from public.email_sends s
    where ${where}
  `;
  return row!;
}

/** Each link clicked in the sends `where` picks, with how many people clicked it, most first. */
export async function linkClicks(db: Db, where: Fragment): Promise<{ link: string; people: number }[]> {
  return db<{ link: string; people: number }[]>`
    select e.link, count(distinct s.id)::int as people
    from public.email_events e join public.email_sends s on s.id = e.send_id
    where e.kind = 'click' and e.link is not null and ${where}
    group by e.link
    order by people desc, e.link
    limit 50
  `;
}

export type CampaignRow = {
  id: string;
  subject: string;
  audienceLabel: string;
  sentAt: Date;
  sentBy: string | null;
  stats: EmailStats;
};

/** Sent campaigns, newest first, each with its counts. */
export async function listCampaigns(db: Db): Promise<CampaignRow[]> {
  const rows = await db<(Omit<CampaignRow, "stats"> & EmailStats)[]>`
    select c.id, c.subject, c.audience_label as "audienceLabel", c.sent_at as "sentAt",
           coalesce(nullif(trim(concat_ws(' ', p.first_name, p.last_name)), ''), u.email) as "sentBy",
           count(s.message_id)::int as sent,
           count(s.id) filter (where s.message_id is null)::int as failed,
           count(s.id) filter (where exists (select 1 from public.email_events e where e.send_id = s.id and e.kind = 'delivery'))::int as delivered,
           count(s.id) filter (where exists (select 1 from public.email_events e where e.send_id = s.id and e.kind in ('open', 'click')))::int as opened,
           count(s.id) filter (where exists (select 1 from public.email_events e where e.send_id = s.id and e.kind = 'click'))::int as clicked,
           count(s.id) filter (where exists (select 1 from public.email_events e where e.send_id = s.id and e.kind = 'bounce'))::int as bounced,
           count(s.id) filter (where exists (select 1 from public.email_events e where e.send_id = s.id and e.kind = 'spam'))::int as spam,
           count(s.id) filter (where exists (select 1 from public.email_events e where e.send_id = s.id and e.kind = 'unsubscribe'))::int as unsubscribed
    from public.email_campaigns c
    left join public.email_sends s on s.campaign_id = c.id
    left join public.profiles p on p.id = c.sent_by left join auth.users u on u.id = p.id
    group by c.id, p.first_name, p.last_name, u.email
    order by c.sent_at desc
  `;
  return rows.map(({ id, subject, audienceLabel, sentAt, sentBy, ...stats }) => ({ id, subject, audienceLabel, sentAt, sentBy, stats }));
}

export type CampaignDetail = {
  id: string;
  subject: string;
  body: RichDoc;
  audience: string;
  audienceLabel: string;
  sentAt: Date;
  sentBy: string | null;
};

export async function getCampaign(db: Db, id: string): Promise<CampaignDetail | null> {
  const [row] = await db<CampaignDetail[]>`
    select c.id, c.subject, c.body, c.audience, c.audience_label as "audienceLabel", c.sent_at as "sentAt",
           coalesce(nullif(trim(concat_ws(' ', p.first_name, p.last_name)), ''), u.email) as "sentBy"
    from public.email_campaigns c
    left join public.profiles p on p.id = c.sent_by left join auth.users u on u.id = p.id
    where c.id = ${id}
  `;
  return row ?? null;
}

/** How many addresses campaigns leave out, by why. */
export async function unsubscribeCounts(db: Db): Promise<{ unsubscribe: number; spam: number; bounce: number }> {
  const [row] = await db<{ unsubscribe: number; spam: number; bounce: number }[]>`
    select count(*) filter (where reason = 'unsubscribe')::int as unsubscribe,
           count(*) filter (where reason = 'spam')::int as spam,
           count(*) filter (where reason = 'bounce')::int as bounce
    from public.email_unsubscribes
    where stream = ${CAMPAIGN_STREAM}
  `;
  return row!;
}
