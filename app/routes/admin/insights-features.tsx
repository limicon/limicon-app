import { card } from "~/components/admin-ui";
import { Bar, CountedNote, InsightFilterBar, WhatCounts } from "~/components/insights-ui";
import { servicesContext } from "~/context";
import { EXPERIENCE_LABELS } from "~/lib/experience";
import { getFeatures, getViews, type DeviceViews, type FeatureUse } from "~/lib/insight-features.server";
import { readInsightRequest } from "~/lib/insight-request.server";
import { countOf, GROUP_MIN, percent } from "~/lib/insights";
import type { Route } from "./+types/insights-features";

export function meta({}: Route.MetaArgs) {
  return [{ title: "Features · Insights · Admin · Limicon" }];
}

export async function loader({ context, request }: Route.LoaderArgs) {
  const { db, edition, filters, recording } = await readInsightRequest(context.get(servicesContext), request);
  const [views, features] = await Promise.all([getViews(db, edition.id, filters, recording), getFeatures(db, edition.id, filters, recording)]);
  return { year: edition.year, filters, recording, views, features, countedAt: new Date() };
}

/** Which view of the Members area people use, and which features (docs/feature-analytics.md → Features). */
export default function InsightsFeatures({ loaderData }: Route.ComponentProps) {
  const { year, filters, recording, views, features, countedAt } = loaderData;
  const recorded = recording.since !== null || recording.over;
  return (
    <>
      <p className="mb-4 max-w-[68ch]">Which parts of Limicon {year} people use. Every figure counts people, and nobody is named.</p>
      <InsightFilterBar key={JSON.stringify(filters)} filters={filters} download="features" />
      <CountedNote recording={recording} countedAt={countedAt} />

      <section aria-labelledby="views-heading" className="mb-8">
        <h2 id="views-heading" className="text-xl font-semibold">Views of the Members area</h2>
        <p className="mt-1 max-w-[68ch] text-sm">
          Phones and computers are counted apart and never added together. Phones don't offer Immersive, so one figure for both would make it look less popular than it is. Compare views within one box.
        </p>
        {recorded ? (
          <div className="mt-3 grid gap-4 lg:grid-cols-2">
            <DeviceCard title="On phones" use={views.phone} kept={recording.over} note="Phones offer Simple and Dreamy. Someone who chose Immersive on a computer sees Dreamy here, and counts under it." />
            <DeviceCard title="On computers" use={views.desktop} kept={recording.over} note="Computers offer all three. Tablets, and phones held sideways, count here because they're offered all three too." />
          </div>
        ) : (
          <p className={`${card} mt-3`}>Not recorded yet, so there's nothing to show. What each member last chose doesn't say whether they were on a phone, so it isn't used here.</p>
        )}
        <WhatCounts
          rows={[
            { label: "Saw it", counts: "People who opened a Members page while it showed in that view. Someone who used two views counts in both, so the figures can add up to more than everyone." },
            { label: "Chose it", counts: "People who picked it on the slider on that kind of screen." },
            { label: `Fewer than ${GROUP_MIN}`, counts: "Too few people to show, so that nobody can be picked out." },
          ]}
        />
      </section>

      <section aria-labelledby="features-heading">
        <h2 id="features-heading" className="text-xl font-semibold">Features</h2>
        <p className="mt-1 max-w-[68ch] text-sm">
          How many of the people who could use each one have. The dates above apply to what's recorded; the rest is as things stand today.
        </p>
        <FeatureTable features={features} />
        <WhatCounts rows={features} />
      </section>
    </>
  );
}

const few = `Fewer than ${GROUP_MIN}`;

function DeviceCard({ title, use, note, kept }: { title: string; use: DeviceViews; note: string; kept: boolean }) {
  const most = Math.max(1, use.people ?? 0, ...use.views.map((v) => v.people ?? 0));
  return (
    <section aria-label={title} className={card}>
      <h3 className="text-lg font-semibold">{title}</h3>
      <p className="text-sm opacity-80">
        {use.people !== null ? `${use.people} ${use.people === 1 ? "person" : "people"} opened the Members area this way.` : kept ? "How many people in all wasn't kept." : `${few} people opened the Members area this way.`}
      </p>
      <dl className="mt-3 space-y-3">
        {use.views.map((v) => (
          <div key={v.view}>
            <dt className="flex flex-wrap items-baseline justify-between gap-x-3">
              <span className="font-semibold">{EXPERIENCE_LABELS[v.view].name}</span>
              <span className="text-sm tabular-nums">{v.people === null ? few : use.people === null ? v.people : countOf(v.people, use.people)}</span>
            </dt>
            <dd className="mt-1">
              {v.people !== null && <Bar share={v.people / most} />}
              <span className="mt-1 block text-sm opacity-80">Chosen on the slider by {v.chose === null ? few.toLowerCase() : v.chose}</span>
            </dd>
          </div>
        ))}
      </dl>
      <p className="mt-3 text-sm opacity-80">{note}</p>
    </section>
  );
}

function FeatureTable({ features }: { features: FeatureUse[] }) {
  return (
    <div role="region" aria-labelledby="features-heading" tabIndex={0} className="mt-3 overflow-x-auto rounded-lg border border-brand-c9dadc bg-white dark:border-brand-24363b dark:bg-brand-12201f">
      <table className="w-full text-left text-sm">
        <thead className="bg-brand-eef3f3 dark:bg-brand-16262a">
          <tr>
            <th scope="col" className="px-3 py-2 font-semibold">Feature</th>
            <th scope="col" className="px-3 py-2 font-semibold">Who could use it</th>
            <th scope="col" className="px-3 py-2 text-right font-semibold">Have used it</th>
            <th scope="col" className="px-3 py-2 text-right font-semibold">Share</th>
            <th scope="col" className="px-3 py-2 text-right font-semibold">Last 7 days</th>
            <th scope="col" className="px-3 py-2 text-right font-semibold">Week before</th>
          </tr>
        </thead>
        <tbody>
          {features.map((f) => {
            const share = f.used === null || f.could === null ? null : percent(f.used, f.could);
            return (
              <tr key={f.key} className="border-t border-brand-e2e8e9 dark:border-brand-24363b">
                <th scope="row" className="px-3 py-2 font-semibold">{f.label}</th>
                <td className="px-3 py-2">{f.could === null ? "" : `${f.could} `}{f.who}</td>
                <td className="px-3 py-2 text-right tabular-nums">{f.used ?? "Not recorded"}</td>
                <td className="px-3 py-2 text-right tabular-nums">{share === null ? "—" : `${share}%`}</td>
                <td className="px-3 py-2 text-right tabular-nums">{f.week?.now ?? "—"}</td>
                <td className="px-3 py-2 text-right tabular-nums">{f.week?.before ?? "—"}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
