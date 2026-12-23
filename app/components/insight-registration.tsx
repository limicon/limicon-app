/** The Registration page's Coming back and Where registrations come from parts (docs/feature-analytics.md → From visitor to account). */
import type { ReactNode } from "react";

import { card } from "~/components/admin-ui";
import { Bar, PartDownload } from "~/components/insights-ui";
import type { Source, Sources } from "~/lib/insight-sources.server";
import { countOf, GROUP_MIN, shareOf, shownGroup, type InsightFilters, type Returning } from "~/lib/insights";

const SOURCE_NAMES: Record<Source, string> = { search: "A search engine", social: "Social media", email: "Email in a browser", other: "Somewhere else, or not known" };

/** Amounts as bars, each with its figure beside it. `share` is how much of the bar is filled. */
function Bars({ rows }: { rows: { label: string; detail?: string; share: number; figure: ReactNode }[] }) {
  return (
    <dl className="mt-3 space-y-3">
      {rows.map(({ label, detail, share, figure }) => (
        <div key={label} className="grid grid-cols-[1fr_auto] items-center gap-x-3 gap-y-1 sm:grid-cols-[15rem_1fr_9rem]">
          <dt className="font-medium">{label}{detail && <span className="font-normal opacity-80"> · {detail}</span>}</dt>
          <dd className="contents">
            <span className="order-3 col-span-2 sm:order-none sm:col-span-1"><Bar share={share} /></span>
            <span className="text-right font-semibold tabular-nums">{figure}</span>
          </dd>
        </div>
      ))}
    </dl>
  );
}

/** Counts out of one whole. A null count is of too few people to show. */
function counted(rows: { label: string; detail?: string; count: number | null }[], of: number) {
  const most = Math.max(1, ...rows.map((row) => row.count ?? 0));
  return rows.map(({ count, ...row }) => ({
    ...row, share: (count ?? 0) / most, figure: count === null ? <span className="text-sm font-normal">Fewer than {GROUP_MIN}</span> : `${count}${shareOf(count, of)}`,
  }));
}

function Heading({ id, children, part, filters }: { id: string; children: string; part: string; filters: InsightFilters }) {
  return (
    <div className="mb-3 flex flex-wrap items-end justify-between gap-3">
      <h2 id={id} className="text-2xl font-semibold">{children}</h2>
      <PartDownload part={part} filters={filters} />
    </div>
  );
}

export function ReturningSection({ returning: r, filters }: { returning: Returning | null; filters: InsightFilters }) {
  const dated = filters.from !== null || filters.to !== null;
  const timed = r ? r.soon.day + r.soon.week + r.soon.later : 0;
  return (
    <section aria-labelledby="returning-heading" className="mb-8">
      <Heading id="returning-heading" part="returning" filters={filters}>Coming in, and coming back</Heading>
      {!r ? <p className={card}>{dated ? "Not known for these dates." : "Not recorded yet."}</p> : r.holders === 0 ? <p className={card}>Nobody {dated ? "got a ticket on these dates" : "has a ticket yet"}.</p> : (
        <>
          <div className={`${card} mb-4`}>
            <h3 className="text-lg font-semibold">Have they opened the Members area?</h3>
            <p className="mt-1 text-sm opacity-80">Out of {r.holders} ticket holders{dated && " who got their ticket on the dates chosen"}.</p>
            <Bars rows={counted([
              { label: "Yes", count: r.came },
              { label: "Not yet", detail: "ticket under a week old", count: r.waiting },
              { label: "Never", detail: "over a week", count: r.never },
              ...(r.unknown > 0 ? [{ label: "Can't tell", count: r.unknown }] : []),
            ], r.holders)} />
            {r.never > 0 && <p className="mt-3 font-semibold">{r.never} {r.never === 1 ? "person" : "people"} might need a welcome email.</p>}
            {r.unknown > 0 && <p className="mt-3 max-w-[68ch] text-sm opacity-80">Can't tell: they turned off having their visits counted, or had their ticket over a week before recording began.</p>}
          </div>
          <div className={`${card} mb-4`}>
            <h3 className="text-lg font-semibold">How long until they first came in?</h3>
            {timed === 0 ? <p className="mt-2">Nobody who got a ticket since recording began has come in yet.</p> : (
              <Bars rows={counted([{ label: "Within a day of their ticket", count: r.soon.day }, { label: "1 to 7 days", count: r.soon.week }, { label: "More than a week", count: r.soon.later }], timed)} />
            )}
          </div>
          <div className={card}>
            <h3 className="text-lg font-semibold">Do they come back?</h3>
            <p className="mt-1 max-w-[68ch] text-sm opacity-80">How many came in again during each week after their first. Weeks start on Monday, and people count only once that whole week is over.</p>
            {r.weeks[0]!.reached === 0 ? <p className="mt-3">Too soon to say.</p> : (
              <Bars rows={r.weeks.filter((week) => week.reached > 0).map(({ reached, back }, i) => ({ label: i === 0 ? "The week after" : `${i + 1} weeks after`, share: back / reached, figure: countOf(back, reached) }))} />
            )}
          </div>
        </>
      )}
    </section>
  );
}

export function SourcesSection({ sources: s, filters }: { sources: Sources; filters: InsightFilters }) {
  const { arrivals } = s;
  const arrived = arrivals ? Object.values(arrivals).reduce((sum, count) => sum + count, 0) : 0;
  const bought = s.holders - s.comped;
  return (
    <section aria-labelledby="sources-heading" className="mb-6">
      <Heading id="sources-heading" part="sources" filters={filters}>Where registrations come from</Heading>
      <div className={`${card} mb-4`}>
        <h3 className="text-lg font-semibold">How visitors arrive</h3>
        <p className="mt-1 max-w-[68ch] text-sm opacity-80">Times someone who wasn't signed in came to the public site from elsewhere, not people. We can't tell which of them went on to register.</p>
        {!arrivals ? <p className="mt-3">{filters.from || filters.to ? "Not known for these dates." : "Not recorded yet."}</p> : arrived === 0 ? <p className="mt-3">None yet.</p> : (
          <Bars rows={counted((Object.keys(SOURCE_NAMES) as Source[]).map((from) => ({ label: SOURCE_NAMES[from], count: arrivals[from] })), arrived)} />
        )}
        <p className="mt-3 max-w-[68ch] text-sm opacity-80">“Somewhere else” includes typing the address, most phone apps and email programs, and sites that don't say where a visitor came from.</p>
      </div>
      <div className={`${card} mb-4`}>
        <h3 className="text-lg font-semibold">How they say they heard about Limicon</h3>
        <p className="mt-1 max-w-[68ch] text-sm opacity-80">
          {countOf(s.heard.answered, s.holders)} ticket holders answered. They use their own words, and the app sorts answers by the words in them, so this is a rough guide. An answer that names two counts in both.
        </p>
        {s.heard.answered > 0 && <Bars rows={counted([...s.heard.groups, { label: "Something else", people: s.heard.other }].map((g) => ({ label: g.label, count: shownGroup(g.people) })), s.heard.answered)} />}
      </div>
      <div className={card}>
        <h3 className="text-lg font-semibold">Which tickets they choose</h3>
        <p className="mt-1 max-w-[68ch] text-sm opacity-80">{bought} bought a ticket{s.comped > 0 && `, and ${s.comped} more were given one`}. Prices are before any coupon. Refunded tickets aren't in it.</p>
        {bought > 0 && (
          <Bars rows={counted(s.tiers.map((t) => ({ label: t.name, detail: t.priceCents === null ? undefined : `$${(t.priceCents / 100).toFixed(t.priceCents % 100 ? 2 : 0)}`, count: t.people })), bought)} />
        )}
      </div>
    </section>
  );
}
