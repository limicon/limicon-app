/** What Summary's Needs attention looks at (docs/feature-analytics.md → Acting on it). The rules are `needsAttention` in app/lib/insights.ts. */
import type { Db } from "~/lib/db.server";
import { getQuietSessions } from "~/lib/insight-demand.server";
import { ticketHolders } from "~/lib/insight-features.server";
import { getHostingHelp, isTeam, type Recording } from "~/lib/insight-funnels.server";
import { fieldLabel } from "~/lib/insight-labels";
import { getReturning } from "~/lib/insight-returning.server";
import { ATTENTION_DAYS, HARVEST_DAYS, type AttentionFacts, type Funnel } from "~/lib/insights";
import { getRegistrationFields } from "~/lib/registration.server";

/** `registration` is the whole edition's funnel, which Summary has already counted. */
export async function getAttentionFacts(sql: Db, editionId: number, team: boolean, recording: Recording, registration: Funnel, now = new Date()): Promise<AttentionFacts> {
  const recent = sql`e.edition_id = ${editionId} and e.at > ${now}::timestamptz - make_interval(days => ${ATTENTION_DAYS}::int) and e.at <= ${now}`;
  const [hosting, quiet, returning, wording, refused, [links], [harvests]] = await Promise.all([
    getHostingHelp(sql, editionId, now),
    getQuietSessions(sql, editionId, team, now),
    getReturning(sql, editionId, { from: null, to: null, team }, recording, now),
    getRegistrationFields(sql, editionId),
    sql<AttentionFacts["refused"]>`
      with sent_back as (
        select e.props->>'form' as form, e.profile_id, e.props->'fields' as fields from public.analytics_events e join public.profiles p on p.id = e.profile_id
        where ${recent} and e.name = 'form_rejected' and (${team} or not ${isTeam(sql)})
      )
      select s.form, f as field, count(distinct s.profile_id)::int as people, (select count(distinct a.profile_id) from sent_back a where a.form = s.form)::int as "all"
      from sent_back s cross join lateral jsonb_array_elements_text(s.fields) f group by 1, 2 order by 3 desc, 1, 2
    `,
    sql<AttentionFacts["links"][]>`
      select count(*) filter (where e.name = 'sign_in_failed')::int as failed, count(*) filter (where e.name = 'signed_in')::int as worked
      from public.analytics_events e where ${recent} and e.name in ('sign_in_failed', 'signed_in')
    `,
    sql<AttentionFacts["harvests"][]>`
      select count(*)::int as of, count(v.profile_id)::int as sent
      from public.session_rsvps r join public.sessions s on s.id = r.session_id
      left join public.session_harvests v on v.session_id = r.session_id and v.profile_id = r.profile_id
      where s.edition_id = ${editionId} and s.published and r.status = 'registered' and s.ends_at <= ${now}::timestamptz - make_interval(days => ${HARVEST_DAYS}::int)
        and r.profile_id in (select m.id from (${ticketHolders(sql, editionId, team)}) m)
    `,
  ]);
  const { steps, gaps } = registration;
  const [answers, checkout] = ["answers", "checkout"].map((key) => steps.findIndex((step) => step.key === key));
  return {
    withoutLink: hosting.withoutLink.map((s) => s.title),
    quiet: quiet.map((s) => s.title),
    refused: refused.map((r) => ({ ...r, field: fieldLabel(r.field, r.form === "registration" ? wording : []) })),
    links: links!,
    unpaid: { stopped: (gaps[answers!]?.stopped ?? 0) + (gaps[checkout!]?.stopped ?? 0), of: steps[answers!]?.reached ?? 0 },
    neverCame: { people: returning?.never ?? 0, of: returning ? returning.came + returning.waiting + returning.never : 0 },
    harvests: harvests!,
  };
}
