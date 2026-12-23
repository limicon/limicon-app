/** The Sessions page's Offered and wanted part (docs/feature-analytics.md → Attending). */
import { Fragment } from "react";

import { card, formatWhen } from "~/components/admin-ui";
import { Bar, PartDownload } from "~/components/insights-ui";
import type { Demand } from "~/lib/insight-demand.server";
import { countOf, mostWanted, perSession, percent, shareOf, TEAM_ZONE, type DemandRow, type InsightFilters } from "~/lib/insights";

export function DemandSection({ demand: d, filters }: { demand: Demand; filters: InsightFilters }) {
  const [type, weekday, time] = [mostWanted(d.byType), mostWanted(d.byWeekday), mostWanted(d.byTime)];
  const each = perSession(d.all);
  const made = d.all.rsvps + d.cancelled;
  return (
    <section aria-labelledby="demand-heading" className="mb-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <h2 id="demand-heading" className="text-2xl font-semibold">Sessions offered and wanted</h2>
        <PartDownload part="demand" filters={filters} />
      </div>
      <p className="mt-1 mb-3 max-w-[68ch] text-sm">
        Sessions on the calendar{filters.from || filters.to ? " that take place on the dates chosen" : ", past and to come"}, and the RSVPs they have now. Sessions just added have had less time to get any.
      </p>
      {d.all.sessions === 0 ? <p className={card}>No sessions are on the calendar{filters.from || filters.to ? " for these dates" : " yet"}.</p> : (
        <>
          <div className={`${card} mb-4`}>
            <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              {[["Sessions", d.all.sessions], ["RSVPs", d.all.rsvps], ["RSVPs per session", each], ["Sessions with no RSVPs", d.empty]].map(([label, value]) => (
                <div key={label}><dt className="text-sm">{label}</dt><dd className="text-2xl font-semibold tabular-nums">{value}</dd></div>
              ))}
            </dl>
            <ul className="mt-4 list-disc space-y-1 pl-5">
              {type && <li>Most wanted type: <strong>{type.label}</strong>, with {perSession(type)} RSVPs per session.</li>}
              {weekday && <li>Most wanted day: <strong>{weekday.label}</strong>, with {perSession(weekday)}.</li>}
              {time && <li>Most wanted time: <strong>{time.label}</strong>, Toronto time, with {perSession(time)}.</li>}
              <li>{countOf(d.going, d.members)} ticket holders have RSVPed to at least one.</li>
              <li>{d.cancelled === 0 ? "No RSVPs have been cancelled." : `${countOf(d.cancelled, made)} RSVPs were cancelled before the session, ${d.cancelledLate} of them in its last 24 hours.`}</li>
              <li>
                {d.all.expected === 0 ? "No online session with RSVPs has ended yet, so it's too soon to say how many come." : `${countOf(d.all.came, d.all.expected)} RSVPs to online sessions that have ended led to the person coming.`}
                {d.dropIns > 0 && ` Hosts ticked off ${d.dropIns} more who came without an RSVP.`}
              </li>
            </ul>
          </div>
          <DemandTable title="By type" first="Type" rows={d.byType} note="A session of two types counts in both." />
          <DemandTable title="By day" first="Day" rows={d.byWeekday} note="Days are Toronto's." />
          <DemandTable title="By time" first="Starts" rows={d.byTime} note="Toronto time. Members elsewhere see their own." />
          <details className="text-sm">
            <summary className="cursor-pointer">What these count</summary>
            <div className="mt-2 max-w-[68ch] space-y-2">
              <p>Each date of a repeating session is one session. Hosts don't RSVP to their own, so they aren't in the RSVPs. With the team left out, their RSVPs are too, but the sessions they host stay in.</p>
              <p>Came: followed the Join link, or were ticked off by the host. It's out of the RSVPs to sessions that have ended, had a meeting link and weren't in person, since following the link is what shows who came.</p>
              <p>Cancelled: the member took back their RSVP before the session began and didn't RSVP again. RSVPs removed because a session came off the calendar aren't in it.</p>
            </div>
          </details>
        </>
      )}
      <div className={`${card} mt-4`}>
        <h3 className="font-semibold">In the next 7 days, with no RSVPs</h3>
        {d.quiet.length === 0 ? <p className="mt-1">None.</p> : (
          <ul className="mt-1 list-disc pl-5">
            {d.quiet.map((s) => <li key={s.id} className="wrap-anywhere">{s.title}, {formatWhen(s.startsAt, { dateStyle: "medium", timeStyle: "short", timeZone: TEAM_ZONE })} Toronto time</li>)}
          </ul>
        )}
      </div>
    </section>
  );
}

function DemandTable({ title, first, rows, note }: { title: string; first: string; rows: DemandRow[]; note: string }) {
  const most = Math.max(1, ...rows.map((row) => perSession(row) ?? 0));
  const number = "px-2 py-2 text-right tabular-nums sm:px-3";
  return (
    <div className="mb-4">
      <h3 className="font-semibold">{title} <span className="text-sm font-normal opacity-80">· {note}</span></h3>
      <div role="region" aria-label={title} tabIndex={0} className="mt-2 overflow-x-auto rounded-lg border border-brand-c9dadc bg-white dark:border-brand-24363b dark:bg-brand-12201f">
        <table className="w-full text-left text-sm">
          <thead className="bg-brand-eef3f3 dark:bg-brand-16262a">
            <tr>
              <th scope="col" className="px-3 py-2 font-semibold">{first}</th>
              <th scope="col" className="px-2 py-2 text-right font-semibold sm:px-3">Sessions</th>
              {/* Left out on phones, so the figure to compare by stays on screen. The CSV has it. */}
              <th scope="col" className="hidden px-3 py-2 text-right font-semibold sm:table-cell">RSVPs</th>
              <th scope="col" className="px-2 py-2 text-right font-semibold sm:px-3 sm:text-left">RSVPs per session</th>
              <th scope="col" className="px-2 py-2 text-right font-semibold sm:px-3">Came</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => {
              const each = perSession(row);
              return (
                <tr key={row.label} className="border-t border-brand-e2e8e9 dark:border-brand-24363b">
                  <th scope="row" className="px-3 py-2 font-semibold">{row.label.split("/").map((part, i) => <Fragment key={part}>{i > 0 && <>/<wbr /></>}{part}</Fragment>)}</th>
                  <td className={number}>{row.sessions}</td>
                  <td className={`${number} hidden sm:table-cell`}>{row.rsvps}</td>
                  <td className="px-2 py-2 tabular-nums sm:w-2/5 sm:px-3">
                    <span className="flex items-center justify-end gap-3 sm:justify-start">
                      <span className="w-10 text-right">{each ?? "—"}</span>
                      <span className="hidden flex-1 sm:block"><Bar share={(each ?? 0) / most} /></span>
                    </span>
                  </td>
                  <td className={`${number} sm:whitespace-nowrap`}>{row.expected === 0 ? "—" : percent(row.came, row.expected) === null ? `${row.came} of ${row.expected}` : `${row.came}${shareOf(row.came, row.expected)}`}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
