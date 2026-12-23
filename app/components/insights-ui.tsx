/** The pieces the console's Insights pages share (docs/feature-analytics.md → The admin pages). */
import { useState, type ReactNode } from "react";
import { Form, NavLink, useSearchParams } from "react-router";

import { card, formatWhen, inputClass, secondaryButton } from "~/components/admin-ui";
import type { Recording } from "~/lib/insight-funnels.server";
import { countOf, dropOffSentence, filterQuery, largestDropOff, percent, RANGES, startToFinish, TEAM_ZONE, type Funnel, type InsightFilters } from "~/lib/insights";

const TABS = [
  { to: "/admin/insights/summary", label: "Summary" },
  { to: "/admin/insights/features", label: "Features" },
  { to: "/admin/insights/registration", label: "Registration" },
  { to: "/admin/insights/sessions", label: "Sessions" },
  { to: "/admin/insights/community", label: "Community" },
  { to: "/admin/insights/forms", label: "Forms" },
];

/** Insights' heading and pages, in the Emails tabs' style. Moving between them keeps the dates and team choice. */
export function InsightTabs() {
  const [query] = useSearchParams();
  return (
    <div className="mb-6 flex flex-wrap items-center justify-between gap-4">
      <h1 className="text-3xl font-semibold">Insights</h1>
      <nav aria-label="Insights" className="grid w-full grid-cols-2 gap-1 rounded-lg border border-brand-c9dadc bg-white p-1 sm:inline-grid sm:w-auto sm:grid-cols-3 lg:grid-cols-6 dark:border-brand-24363b dark:bg-brand-12201f">
        {TABS.map(({ to, label }) => (
          <NavLink
            key={to}
            to={query.size ? `${to}?${query}` : to}
            className={({ isActive }) =>
              `flex items-center justify-center rounded-lg px-2 py-2 text-center text-sm font-semibold sm:px-4 sm:text-base ${isActive ? "bg-brand-15383f text-warm-f3e6d7 dark:bg-warm-f3e6d7 dark:text-brand-15383f" : "hover:bg-black/5 dark:hover:bg-white/10"}`
            }
          >
            {label}
          </NavLink>
        ))}
      </nav>
    </div>
  );
}

/** The bar on every page: dates, whether the team counts, and the download. All of it lives in the address. `dates` is off where they don't apply. */
export function InsightFilterBar({ filters, download, dates = true }: { filters: InsightFilters; download: string; dates?: boolean }) {
  const [range, setRange] = useState<string>(filters.range);
  const csv = filterQuery(filters);
  csv.set("page", download);
  return (
    <Form method="get" className={`${card} mb-4 flex flex-wrap items-end gap-x-4 gap-y-3 !p-4`}>
      {dates ? (
        <>
          <label className="text-sm font-medium">
            Dates
            <select name="range" value={range} onChange={(e) => setRange(e.target.value)} className={`${inputClass} mt-1`}>
              {RANGES.map((r) => <option key={r.value} value={r.value}>{r.label}</option>)}
            </select>
          </label>
          {range === "custom" && (
            <>
              <label className="text-sm font-medium">From<input type="date" name="from" defaultValue={filters.first ?? ""} className={`${inputClass} mt-1`} /></label>
              <label className="text-sm font-medium">To<input type="date" name="to" defaultValue={filters.last ?? ""} className={`${inputClass} mt-1`} /></label>
            </>
          )}
        </>
      ) : (
        // Kept for the tabs whose dates can be chosen.
        [...filterQuery({ ...filters, team: false })].map(([name, value]) => <input key={name} type="hidden" name={name} value={value} />)
      )}
      <label className="flex items-center gap-2 py-2 text-sm font-medium">
        <input type="checkbox" name="team" value="1" defaultChecked={filters.team} className="size-4" /> Include the team
      </label>
      <button type="submit" className={`${secondaryButton} mb-0.5`}>Show</button>
      <a href={`/admin/insights.csv?${csv}`} className={`${secondaryButton} mb-0.5 sm:ml-auto`}>Download CSV</a>
    </Form>
  );
}

/** A download of one part of a page, under the page's own filters. */
export function PartDownload({ part, filters }: { part: string; filters: InsightFilters }) {
  const csv = filterQuery(filters);
  csv.set("page", part);
  return <a href={`/admin/insights.csv?${csv}`} className={secondaryButton}>Download these as CSV</a>;
}

/** When the page was counted and what recording covers, so an empty figure isn't taken for no use. */
export function CountedNote({ recording, countedAt }: { recording: Recording; countedAt: Date }) {
  return (
    <p className="mb-6 text-sm opacity-80">
      Counted {formatWhen(countedAt, { dateStyle: "medium", timeStyle: "short", timeZone: TEAM_ZONE })}, Toronto time.{" "}
      {recording.over
        ? "This edition's detailed records have been deleted, so what they showed comes from the totals that were kept, for the whole edition only."
        : recording.since
          ? `What people open and choose has been recorded since ${formatWhen(recording.since, { dateStyle: "long", timeZone: TEAM_ZONE })}. Members who turned that off in Settings aren't in it.`
          : "What people open and choose isn't recorded yet. It starts once Record statistics is ticked on the Limicon page."}
    </p>
  );
}

/** One amount as a bar, its figure beside it. */
export function Bar({ share }: { share: number }) {
  return (
    <div aria-hidden="true" className="h-5 rounded bg-brand-eef3f3 dark:bg-brand-16262a">
      <div className="h-full rounded bg-brand-2e6b78 dark:bg-brand-8cc7d3" style={{ width: `${Math.max(share * 100, share > 0 ? 1 : 0)}%` }} />
    </div>
  );
}

/**
 * A funnel, with what happened between each step and the next in the gap between them. `about` holds
 * what's known about a gap, by the step before it, shown when the gap is opened.
 */
export function FunnelView({ id, title, note, funnel, about = {}, extra }: {
  id: string; title: string; note: string; funnel: Funnel; about?: Record<string, ReactNode>; extra?: string[];
}) {
  const worst = largestDropOff(funnel);
  const most = Math.max(1, ...funnel.steps.map((step) => step.reached ?? 0));
  const whole = startToFinish(funnel);
  return (
    <section aria-labelledby={id} className={`${card} mb-6`}>
      <h2 id={id} className="text-xl font-semibold">{title}</h2>
      <p className="mt-1 text-sm opacity-80">{note}</p>
      <p className="mt-3 font-semibold">{dropOffSentence(funnel)}</p>
      <ol className="mt-4">
        {funnel.steps.map((step, i) => {
          const gap = funnel.gaps[i];
          return (
            <li key={step.key}>
              <div className={`grid grid-cols-[1fr_auto] items-center gap-x-3 gap-y-1 sm:grid-cols-[14rem_1fr_3.5rem] ${step.reached === null ? "opacity-75" : ""}`}>
                <span className="font-medium">{step.label}</span>
                <div className="order-3 col-span-2 sm:order-none sm:col-span-1">
                  {step.reached === null ? <span className="text-sm italic">Not recorded yet</span> : <Bar share={step.reached / most} />}
                </div>
                <span className="text-right font-semibold tabular-nums">{step.reached ?? "—"}</span>
              </div>
              {i < funnel.steps.length - 1 && (
                <div className="my-2 text-sm sm:pl-[14.75rem]">
                  {gap ? (
                    <GapLine worst={i === worst && gap.stopped > 0} about={about[step.key]}>
                      <span aria-hidden="true">▼ </span>
                      {gap.stopped} stopped{gap.stopped > 0 && percent(gap.stopped, gap.reached) !== null && ` (${percent(gap.stopped, gap.reached)}%)`}
                      {gap.inProgress > 0 && ` · ${gap.inProgress} in progress`}
                      {gap.unknown > 0 && ` · ${gap.unknown} we can't tell`}
                    </GapLine>
                  ) : <span className="block h-2" />}
                </div>
              )}
            </li>
          );
        })}
      </ol>
      <p className="mt-4 border-t border-brand-e2e8e9 pt-3 text-sm dark:border-brand-24363b">
        {[
          whole && `Started to finished: ${countOf(whole.finished, whole.started)}.`,
          ...(extra ?? []),
          funnel.skipped > 0 && `${funnel.skipped} left out, who got further without one of the steps showing.`,
        ].filter(Boolean).join(" ")}
      </p>
      <details className="mt-3 text-sm">
        <summary className="cursor-pointer">Show as a table</summary>
        {/* Focusable, so the arrow keys can scroll it. */}
        <div role="region" aria-labelledby={id} tabIndex={0} className="mt-2 overflow-x-auto">
          <table className="w-full text-left">
            <thead>
              <tr>{["Step", "Reached", "Continued", "Stopped", "In progress", "Can't tell"].map((h, i) => <th key={h} scope="col" className={`py-1 pr-3 font-semibold ${i ? "text-right" : ""}`}>{h}</th>)}</tr>
            </thead>
            <tbody>
              {funnel.steps.map((step, i) => {
                const gap = funnel.gaps[i];
                return (
                  <tr key={step.key} className="border-t border-brand-e2e8e9 dark:border-brand-24363b">
                    <th scope="row" className="py-1 pr-3 font-normal">{step.label}</th>
                    {[step.reached ?? "Not recorded yet", gap?.continued, gap && (gap.stopped ? countOf(gap.stopped, gap.reached) : 0), gap?.inProgress, gap?.unknown].map((value, n) => (
                      <td key={n} className="py-1 pr-3 text-right tabular-nums">{value ?? ""}</td>
                    ))}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </details>
      <WhatCounts rows={funnel.steps}>
        <p>Someone in progress reached a step recently, or is waiting for a date to come. They count as stopped once that time has passed. Someone counts at a step only once they've done every step before it.</p>
      </WhatCounts>
    </section>
  );
}

function GapLine({ worst, about, children }: { worst: boolean; about?: ReactNode; children: ReactNode }) {
  const line = (
    <>
      {children}
      {worst && <strong className="ml-2 whitespace-nowrap"><span aria-hidden="true">⚠ </span>Largest drop-off</strong>}
    </>
  );
  if (!about) return <p>{line}</p>;
  return (
    <details>
      <summary className="cursor-pointer">{line}</summary>
      <div className="mt-2 mb-3 rounded-lg border border-brand-c9dadc p-3 dark:border-brand-24363b">
        <h3 className="font-semibold">What we know about this step</h3>
        <p className="mb-2 opacity-80">What happened here, which needn't be why people stopped.</p>
        {about}
      </div>
    </details>
  );
}

/** "What this counts": what each figure means. */
export function WhatCounts({ rows, children }: { rows: { label: string; counts: string }[]; children?: ReactNode }) {
  return (
    <details className="mt-2 text-sm">
      <summary className="cursor-pointer">What this counts</summary>
      <div className="mt-2 max-w-[68ch] space-y-2">
        {children}
        <dl className="space-y-1">
          {rows.map((row) => (
            <div key={row.label}><dt className="inline font-semibold">{row.label}: </dt><dd className="inline">{row.counts}</dd></div>
          ))}
        </dl>
      </div>
    </details>
  );
}

/** Which fields a form was refused for, by how many people each stopped. */
export function RefusedFieldList({ fields, hidden }: { fields: { label: string; people: number }[]; hidden: number }) {
  if (!fields.length && !hidden) return <p>The form hasn't been refused for anything.</p>;
  return (
    <>
      {fields.length > 0 && (
        <>
          <p>People the form was sent back to, by the question that needed fixing:</p>
          <ul className="mt-1 list-disc pl-5">{fields.map((f) => <li key={f.label}>{f.label}: {f.people} people</li>)}</ul>
        </>
      )}
      {hidden > 0 && <p className="mt-1">{hidden} {hidden === 1 ? "question" : "questions"} stopped fewer than 5 people each, so {hidden === 1 ? "it isn't" : "they aren't"} listed.</p>}
    </>
  );
}
