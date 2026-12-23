import { Link } from "react-router";

import { card } from "~/components/admin-ui";
import { CountedNote, InsightFilterBar, WhatCounts } from "~/components/insights-ui";
import { WeeklyChart } from "~/components/weekly-chart";
import { servicesContext } from "~/context";
import { getFunnel, type FunnelKey } from "~/lib/insight-funnels.server";
import { readInsightRequest } from "~/lib/insight-request.server";
import { getSummary, type Measure, type SummaryMeasure } from "~/lib/insight-summary.server";
import { changeFrom, dropOffSentence, percent } from "~/lib/insights";
import type { Route } from "./+types/insights-summary";

export function meta({}: Route.MetaArgs) {
  return [{ title: "Summary · Insights · Admin · Limicon" }];
}

const FUNNELS: { key: FunnelKey; label: string; to: string }[] = [
  { key: "registration", label: "Registering", to: "/admin/insights/registration" },
  { key: "hosting", label: "Hosting a session", to: "/admin/insights/sessions" },
  { key: "attending", label: "Attending a session", to: "/admin/insights/sessions" },
];

export async function loader({ context, request }: Route.LoaderArgs) {
  const { db, edition, filters, recording } = await readInsightRequest(context.get(servicesContext), request);
  const whole = { from: null, to: null, team: filters.team };
  const [summary, ...funnels] = await Promise.all([
    getSummary(db, edition.id, filters, recording),
    ...FUNNELS.map(({ key }) => getFunnel(db, key, edition.id, whole, recording)),
  ]);
  const [account, ticket] = ["account", "ticket"].map((key) => funnels[0]!.funnel.steps.find((step) => step.key === key)!.reached ?? 0);
  return {
    year: edition.year, filters, recording, summary, bought: { account: account!, ticket: ticket! },
    dropOffs: funnels.map(({ funnel }) => dropOffSentence(funnel)), countedAt: new Date(),
  };
}

const COUNTS: { key: Measure; label: string; chart: string; unit: string; counts: string }[] = [
  { key: "active", label: "Active members", chart: "Active members", unit: "People", counts: "Ticket holders who opened any page of the Members area in those days, out of those whose visits are counted. Someone who came five times counts once, so the weeks can't be added up." },
  { key: "tickets", label: "Ticket holders", chart: "New ticket holders", unit: "People", counts: "People with a paid or comp ticket now, by the week they got it. Refunded tickets aren't in it. The share who bought leaves out comped people, who don't go through checkout, and includes people refunded later." },
  { key: "sessions", label: "Sessions on the calendar", chart: "Sessions published", unit: "Sessions", counts: "Published sessions, by the week each was first published. Each date of a repeating session counts. A session taken off the calendar leaves its week too." },
  { key: "rsvps", label: "RSVPs per ticket holder", chart: "RSVPs", unit: "RSVPs", counts: "RSVPs ticket holders have now, waitlists included, by the week they were made. Cancelled ones aren't in it, so earlier weeks can go down." },
  { key: "harvests", label: "Session Harvests sent", chart: "Session Harvests", unit: "Forms", counts: "Forms sent for sessions that have ended, out of one for each RSVP with a place. By week, it counts every form sent, including from people who came without an RSVP." },
];

/** How Limicon is going at a glance, and week by week (docs/feature-analytics.md → Summary). */
export default function InsightsSummary({ loaderData }: Route.ComponentProps) {
  const { year, filters, recording, summary, bought, dropOffs, countedAt } = loaderData;
  const { measures, members, counted } = summary;
  const headline: Record<Measure, { value: string | number; detail: string }> = {
    active: {
      value: measures.active.lastWeek ?? "—",
      detail: measures.active.lastWeek === null ? (recording.over ? "Only the weekly figures were kept" : "Not recorded yet") : `in the last 7 days, of ${counted} ticket holders${share(measures.active.lastWeek, counted)}`,
    },
    tickets: { value: members, detail: bought.account === 0 ? "with a ticket now" : `${bought.ticket} of ${bought.account} people with an account bought one${share(bought.ticket, bought.account)}` },
    sessions: { value: summary.sessions, detail: "published" },
    rsvps: { value: members ? (summary.rsvps / members).toFixed(1) : "—", detail: `${summary.rsvps} RSVPs in all` },
    harvests: { value: summary.harvestsSent, detail: summary.harvestsOwed ? `of ${summary.harvestsOwed} asked for${share(summary.harvestsSent, summary.harvestsOwed)}` : "None asked for yet: no session with RSVPs has ended" },
  };
  return (
    <>
      <p className="mb-4 max-w-[68ch]">How Limicon {year} is going so far, and what changed in the last 7 days. Every figure is a count, and nobody is named.</p>
      <InsightFilterBar key={JSON.stringify(filters)} filters={filters} download="summary" dates={false} />
      <CountedNote recording={recording} countedAt={countedAt} />

      <section aria-labelledby="figures-heading" className="mb-8">
        <h2 id="figures-heading" className="text-xl font-semibold">At a glance</h2>
        <dl className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {COUNTS.map(({ key, label }) => (
            <div key={key} className={card}>
              <dt className="text-sm font-semibold">{label}</dt>
              <dd className="mt-1">
                <span className="block text-3xl font-semibold tabular-nums">{headline[key].value}</span>
                <span className="block text-sm">{headline[key].detail}</span>
                {summary.current && <span className="mt-2 block text-sm opacity-80">{changeLine(key, measures[key])}</span>}
              </dd>
            </div>
          ))}
        </dl>
      </section>

      <section aria-labelledby="stops-heading" className="mb-8">
        <h2 id="stops-heading" className="text-xl font-semibold">Where people stop</h2>
        <ul className="mt-3 grid gap-3">
          {FUNNELS.map(({ key, label, to }, i) => (
            <li key={key} className={card}>
              <h3 className="font-semibold">{label}</h3>
              <p className="mt-1">{dropOffs[i]}</p>
              <Link to={`${to}${filters.team ? "?team=1" : ""}`} className="mt-1 inline-block text-sm underline">See every step<span className="sr-only"> of {label.toLowerCase()}</span></Link>
            </li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="weeks-heading">
        <h2 id="weeks-heading" className="text-xl font-semibold">Week by week</h2>
        <p className="mt-1 max-w-[68ch] text-sm">
          {summary.current ? "The last 12 weeks. This week isn't over, so its column is still growing." : "The 12 weeks up to the end of Limicon."} Weeks start on Monday, Toronto time.
          Each chart has its own scale.
        </p>
        <div className="mt-3 grid gap-4 lg:grid-cols-2">
          {COUNTS.map(({ key, chart, unit }) => (
            <WeeklyChart key={key} title={chart} unit={unit} weeks={measures[key].weekly} last={summary.current ? "This week" : undefined} note={missingNote(measures[key])} />
          ))}
        </div>
      </section>
      <WhatCounts rows={COUNTS} />
    </>
  );
}

/** " (64%)", or nothing when it's of too few. */
function share(part: number, whole: number): string {
  const rate = percent(part, whole);
  return rate === null ? "" : ` (${rate}%)`;
}

function changeLine(key: Measure, { lastWeek, weekBefore }: SummaryMeasure): string {
  if (lastWeek === null) return "";
  if (weekBefore === null) return "Nothing to compare with until two weeks have been recorded.";
  const change = changeFrom(lastWeek, weekBefore);
  return key === "active" ? `${change[0]!.toUpperCase()}${change.slice(1)}.` : `${lastWeek} in the last 7 days, ${change}.`;
}

const missingNote = ({ weekly }: SummaryMeasure) =>
  weekly.every((w) => w.count === null) ? "not recorded" : weekly.some((w) => w.count === null) ? "weeks before recording began are blank" : undefined;
