/**
 * What the Forms page counts (docs/feature-analytics.md → Feedback forms): how many of the forms the
 * app asks for after a session are sent, how far the rest got, and how soon they come. It counts
 * forms, not people, since someone owes one for each session. What anyone answered is never read here.
 */
import type { Db } from "~/lib/db.server";
import { FEEDBACK_KIND_LIST, type FeedbackKind } from "~/lib/feedback";
import { activePeople, ticketHolders } from "~/lib/insight-features.server";
import type { Recording } from "~/lib/insight-funnels.server";
import { OUTCOMES, SOONNESS, type InsightFilters, type Outcome, type Soonness } from "~/lib/insights";

type Dates = Pick<InsightFilters, "from" | "to" | "team">;

export type FormUse = {
  kind: FeedbackKind;
  asked: number;
  outcomes: Record<Outcome, number>;
  sent: Record<Soonness, number>;
  /** Not sent yet, for sessions that ended in the last 7 days, so they may still come. */
  recent: number;
  /** Sent by people who weren't asked, such as someone who came without an RSVP. */
  unasked: number;
};

const COUNTS = [...OUTCOMES, ...SOONNESS, "recent", "unasked"] as const;
const TABLES = { host: "host_feedback", harvest: "session_harvests", content: "session_content" } as const satisfies Record<FeedbackKind, string>;

/**
 * Each form about sessions that ended on the filters' dates. Hosts and co-hosts are asked for Host
 * Feedback and session content, and members with a place for a harvest, as app/lib/feedback.server.ts has it.
 */
export async function getFormUse(sql: Db, editionId: number, filters: Dates, recording: Recording, now = new Date()): Promise<FormUse[]> {
  if (recording.over && !filters.from && !filters.to) {
    const kept = await sql<{ name: string; dimension: string; people: number }[]>`
      select name, dimension, sum(people)::int as people from public.analytics_totals
      where edition_id = ${editionId} and period = 'edition' and name = any (${FEEDBACK_KIND_LIST.map(totalName)}::text[]) and (${filters.team} or not team) group by 1, 2
    `;
    if (kept.length) return FEEDBACK_KIND_LIST.map((kind) => formUse(kind, (key) => kept.find((row) => row.name === totalName(kind) && row.dimension === key)?.people ?? 0));
  }
  return Promise.all(FEEDBACK_KIND_LIST.map((kind) => countForm(sql, kind, editionId, filters, recording, now)));
}

async function countForm(sql: Db, kind: FeedbackKind, editionId: number, { from, to, team }: Dates, recording: Recording, now: Date): Promise<FormUse> {
  const since = recording.over ? null : recording.since;
  const people = kind === "harvest" ? ticketHolders(sql, editionId, team) : activePeople(sql, team);
  const [row] = await sql<Record<(typeof COUNTS)[number], number>[]>`
    with people as materialized (select p.id, p.count_visits from (${people}) p),
    ended as (
      select s.id, s.ends_at from public.sessions s
      where s.edition_id = ${editionId} and s.published and s.ends_at <= ${now}
        and (${from}::timestamptz is null or s.ends_at >= ${from}) and (${to}::timestamptz is null or s.ends_at < ${to})
    ),
    asked as (
      ${kind === "harvest"
        ? sql`select r.session_id, r.profile_id from public.session_rsvps r where r.status = 'registered'`
        : sql`select h.session_id, h.profile_id from public.session_hosts h`}
    ),
    opened as materialized (
      -- An opened form, or one sent back for something missing.
      select distinct e.session_id, e.profile_id from public.analytics_events e
      where ${since !== null} and e.edition_id = ${editionId} and e.name = 'page_viewed' and e.route = '/members/feedback/:kind/:sessionId'
        and e.props->>'form' = ${kind} and e.session_id is not null and e.profile_id is not null
    ),
    forms as (
      select a.profile_id is not null as asked, s.ends_at, f.submitted_at, p.count_visits, d.profile_id is not null as drafted, o.profile_id is not null as opened
      from ended s
      join (select session_id, profile_id from asked union select session_id, profile_id from ${sql(`public.${TABLES[kind]}`)}) any_form on any_form.session_id = s.id
      join people p on p.id = any_form.profile_id
      left join asked a on a.session_id = s.id and a.profile_id = p.id
      left join ${sql(`public.${TABLES[kind]}`)} f on f.session_id = s.id and f.profile_id = p.id
      left join public.feedback_drafts d on d.kind = ${kind} and d.session_id = s.id and d.profile_id = p.id
      left join opened o on o.session_id = s.id and o.profile_id = p.id
    ),
    placed as (
      select *, extract(epoch from submitted_at - ends_at) / 86400 as days,
             case when submitted_at is not null then 'sent' when drafted then 'draft' when opened then 'opened'
                  -- Whoever isn't counted, or was asked before counting began, may well have opened it.
                  when ${since}::timestamptz is null or not count_visits or ends_at < ${since}::timestamptz then 'unknown' else 'unopened' end as outcome
      from forms
    )
    select ${OUTCOMES.map((key) => sql`count(*) filter (where asked and outcome = ${key})::int as ${sql(key)},`)}
           count(*) filter (where asked and days <= 1)::int as day, count(*) filter (where asked and days > 1 and days <= 3)::int as three_days,
           count(*) filter (where asked and days > 3 and days <= 7)::int as week, count(*) filter (where asked and days > 7)::int as later,
           count(*) filter (where asked and submitted_at is null and ends_at > ${now}::timestamptz - interval '7 days')::int as recent,
           count(*) filter (where not asked)::int as unasked
    from placed
  `;
  return formUse(kind, (key) => row![key]);
}

function formUse(kind: FeedbackKind, count: (key: (typeof COUNTS)[number]) => number): FormUse {
  const outcomes = Object.fromEntries(OUTCOMES.map((key) => [key, count(key)])) as FormUse["outcomes"];
  return {
    kind, outcomes, asked: OUTCOMES.reduce((sum, key) => sum + outcomes[key], 0),
    sent: Object.fromEntries(SOONNESS.map((key) => [key, count(key)])) as FormUse["sent"], recent: count("recent"), unasked: count("unasked"),
  };
}

const totalName = (kind: FeedbackKind) => `form_use_${kind}`;

/** Keeps each form's counts, since who opened one can't be worked out once events are deleted. The team is counted apart. */
export async function storeFormTotals(sql: Db, edition: { id: number; year: number }, recording: Recording, now: Date) {
  const [members, everyone] = [
    await getFormUse(sql, edition.id, { from: null, to: null, team: false }, recording, now),
    await getFormUse(sql, edition.id, { from: null, to: null, team: true }, recording, now),
  ];
  const flat = (use: FormUse): Record<(typeof COUNTS)[number], number> => ({ ...use.outcomes, ...use.sent, recent: use.recent, unasked: use.unasked });
  const totals = everyone.flatMap((use, i) => COUNTS.flatMap((key) => {
    const own = flat(members[i]!)[key];
    return [{ name: totalName(use.kind), dimension: key, team: false, people: own }, { name: totalName(use.kind), dimension: key, team: true, people: flat(use)[key] - own }];
  }));
  await sql`delete from public.analytics_totals where edition_id = ${edition.id} and period = 'edition' and name = any (${FEEDBACK_KIND_LIST.map(totalName)}::text[])`;
  await sql`
    insert into public.analytics_totals (edition_id, period, starts_on, name, dimension, team, events, people)
    select ${edition.id}, 'edition', make_date(${edition.year}::int, 1, 1), t.name, t.dimension, t.team, t.people, t.people
    from jsonb_to_recordset(${sql.json(totals)}) as t (name text, dimension text, team boolean, people integer)
  `;
}

export type OwnForm = { id: string; title: string; shown: boolean; answers: number; lastWeek: number };

/** The forms admins made, and how many answers each has. Who opened one isn't recorded. */
export async function getOwnForms(sql: Db, filters: Dates, now = new Date()): Promise<OwnForm[]> {
  return [...await sql<OwnForm[]>`
    select f.id, f.title, f.shown, count(r.id)::int as answers, count(r.id) filter (where r.created_at > ${now}::timestamptz - interval '7 days')::int as "lastWeek"
    from public.custom_forms f
    left join public.custom_form_responses r on r.form_id = f.id
      and (${filters.from}::timestamptz is null or r.created_at >= ${filters.from}) and (${filters.to}::timestamptz is null or r.created_at < ${filters.to})
      and (${filters.team} or not exists (select 1 from public.admin_permissions a where a.profile_id = r.profile_id))
    group by f.id order by f.title
  `];
}
