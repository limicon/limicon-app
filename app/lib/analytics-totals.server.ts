/**
 * The daily job behind Limicon's statistics (docs/feature-analytics.md → Totals and deletion): adds
 * recent events into `analytics_totals`, which name nobody, then deletes events past their date.
 */
import type { Db } from "~/lib/db.server";
import { storeCommunityTotals } from "~/lib/insight-community.server";
import { storeFormTotals } from "~/lib/insight-forms.server";
import { getRecording, hasFunnelTotals, storeFunnelTotals } from "~/lib/insight-funnels.server";
import { storeReturning } from "~/lib/insight-returning.server";
import { storeArrivals } from "~/lib/insight-sources.server";
import { storeActiveWeeks } from "~/lib/insight-summary.server";
import { KEEP_DAYS } from "~/lib/insights";

/** The days counted again each run, so a missed one repairs itself. */
const RECOUNT_DAYS = 3;
/** Events made once an edition is past its date still get counted before they go. */
const LATE_DAYS = 14;

/**
 * Each event as the totals it adds to: everything, its route, and each group it falls in, such as
 * `kind:google`. The view a member sees is always counted with their screen, as `view:dreamy:phone`
 * or `view:dreamy:desktop`: phones aren't offered Immersive, so one figure for both would mislead.
 */
const COUNTED = `
  select e.edition_id, (e.at at time zone 'America/Toronto')::date as day, e.name, e.profile_id, d.route, d.dimension,
         exists (select 1 from public.admin_permissions a where a.profile_id = e.profile_id) as team
  from public.analytics_events e
  cross join lateral (select case e.props->>'width' when 'small' then 'phone' when 'medium' then 'desktop' when 'large' then 'desktop' end as device) w
  cross join lateral (
    select '' as route, '' as dimension
    union all select e.route, '' where e.route is not null
    union all select '', 'device:' || w.device where w.device is not null
    union all
      select '', p.key || ':' || (p.value #>> '{}') || case when p.key = 'view' and w.device is not null then ':' || w.device else '' end
      from jsonb_each(e.props) p
      where jsonb_typeof(p.value) in ('string', 'boolean') or (p.key = 'tier' and jsonb_typeof(p.value) = 'number')
    union all
      select '', case when e.name = 'form_rejected' then (e.props->>'form') || '.' else p.key || ':' end || item
      from jsonb_each(e.props) p cross join lateral jsonb_array_elements_text(case when jsonb_typeof(p.value) = 'array' then p.value else '[]' end) item
  ) d
`;

export async function rollUpAnalytics(sql: Db, now = new Date()) {
  await sql.begin(async (tx) => {
    const editions = await tx<{ id: number; year: number; today: string; from: string; week: string; past: boolean }[]>`
      select e.id::int as id, e.year, t.today::text as today, (t.today - ${RECOUNT_DAYS}::int)::text as "from",
             date_trunc('week', t.today - ${RECOUNT_DAYS}::int)::date::text as week,
             coalesce(e.ends_on + ${KEEP_DAYS}::int < t.today, false) as past
      from public.editions e
      cross join (select (${now}::timestamptz at time zone 'America/Toronto')::date as today) t
      where exists (select 1 from public.analytics_events a where a.edition_id = e.id)
    `;
    for (const { id, year, today, from, week, past } of editions) {
      // Once an edition is past its date, its earlier events may be gone, so its weeks and its whole
      // stay as they were last counted.
      await tx`
        delete from public.analytics_totals
        where edition_id = ${id}
          and ((period = 'day' and starts_on >= ${from}::date) or (not ${past}::boolean and (period = 'edition' or (period = 'week' and starts_on >= ${week}::date))))
      `;
      await tx`
        insert into public.analytics_totals (edition_id, period, starts_on, name, route, dimension, team, events, people)
        select c.edition_id, p.period, p.starts_on, c.name, c.route, c.dimension, c.team, count(*), count(distinct c.profile_id)
        from (${tx.unsafe(COUNTED)} where e.edition_id = ${id}) c
        cross join lateral (values
          ('day', c.day, c.day >= ${from}::date),
          ('week', date_trunc('week', c.day)::date, not ${past}::boolean and c.day >= ${week}::date),
          ('edition', make_date(${year}::int, 1, 1), not ${past}::boolean)
        ) as p (period, starts_on, counted)
        where p.counted and c.day < ${today}::date
        group by 1, 2, 3, 4, 5, 6, 7
      `;
      const db = tx as unknown as Db;
      if (!past) {
        await storeActiveWeeks(db, id, { week, today });
        const recording = await getRecording(db, id, now);
        await storeCommunityTotals(db, { id, year }, recording, now);
        await storeFormTotals(db, { id, year }, recording, now);
        await storeReturning(db, { id, year }, recording, now);
        await storeArrivals(db, { id, year });
      }
      // The funnels, once a day until the edition is past its date, and in any case before its events go.
      if (!past || !(await hasFunnelTotals(db, id))) await storeFunnelTotals(db, { id, year }, now);
      if (past) await tx`delete from public.analytics_events where edition_id = ${id} and at < ${now}::timestamptz - make_interval(days => ${LATE_DAYS}::int)`;
    }
  });
}
