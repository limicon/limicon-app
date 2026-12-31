import { Link } from "react-router";

import { card } from "~/components/admin-ui";
import { ReturningSection, SourcesSection } from "~/components/insight-registration";
import { CountedNote, FunnelView, InsightFilterBar, RefusedFieldList } from "~/components/insights-ui";
import { servicesContext } from "~/context";
import { getFunnel, getRefusedFields, getRegistrationTotals } from "~/lib/insight-funnels.server";
import { fieldLabel } from "~/lib/insight-labels";
import { readInsightRequest } from "~/lib/insight-request.server";
import { getReturning } from "~/lib/insight-returning.server";
import { getSources } from "~/lib/insight-sources.server";
import { RATE_MIN } from "~/lib/insights";
import { getRegistrationFields } from "~/lib/registration.server";
import type { Route } from "./+types/insights-registration";

export function meta({}: Route.MetaArgs) {
  return [{ title: "Registration · Insights · Admin · Limicon" }];
}

export async function loader({ context, request }: Route.LoaderArgs) {
  const services = context.get(servicesContext);
  const { db, edition, filters, recording } = await readInsightRequest(services, request);
  const since = recording.over ? null : recording.since;
  const [result, totals, refused, wording, privileges, returning, sources] = await Promise.all([
    getFunnel(db, "registration", edition.id, filters, recording),
    since ? getRegistrationTotals(db, edition.id, filters, since) : null,
    since ? getRefusedFields(db, edition.id, "registration", filters) : null,
    getRegistrationFields(db, edition.id),
    services.privileges(),
    getReturning(db, edition.id, filters, recording),
    getSources(db, edition.id, filters, recording),
  ]);
  return {
    year: edition.year, filters, recording, ...result, totals, returning, sources, countedAt: new Date(),
    refused: refused && { ...refused, fields: refused.fields.map((f) => ({ label: fieldLabel(f.field, wording), people: f.people })) },
    canSeeOrders: privileges.has("orders"),
  };
}

/** Where people stop between starting to register and coming in with a ticket (docs/feature-analytics.md → Registration). */
export default function InsightsRegistration({ loaderData }: Route.ComponentProps) {
  const { year, filters, recording, funnel, comped, totals, refused, canSeeOrders, returning, sources, countedAt } = loaderData;
  return (
    <>
      <p className="mb-4 max-w-[68ch]">Where people stop on the way to Limicon {year}, whether they come back, and where they come from. Nobody is named.</p>
      <InsightFilterBar key={JSON.stringify(filters)} filters={filters} download="registration" />
      <CountedNote recording={recording} countedAt={countedAt} />

      {totals && (
        <section aria-labelledby="before-heading" className={`${card} mb-6`}>
          <h2 id="before-heading" className="text-xl font-semibold">Visits and accounts</h2>
          <p className="mt-1 max-w-[68ch] text-sm opacity-80">These count times, not people: one person coming back five times is five. So no drop-off can be worked out from them.</p>
          <dl className="mt-3 grid gap-3 sm:grid-cols-3">
            <Total label="Tickets page opened" value={totals.ticketsPage} />
            <Total label="Asked to sign in" value={totals.askedByEmail + totals.askedByGoogle} detail={`${totals.askedByEmail} by email · ${totals.askedByGoogle} with Google`} />
            <Total
              label="Accounts per 100 arrivals"
              value={totals.arrivals < RATE_MIN ? "—" : ((totals.accounts / totals.arrivals) * 100).toFixed(1)}
              detail={`${totals.accounts} new accounts · ${totals.arrivals} arrivals. Not a share of people: watch how it changes`}
            />
          </dl>
        </section>
      )}

      <FunnelView
        id="registration-heading"
        title="From contact info to the Members area"
        note={filters.from || filters.to ? "People who started on the dates chosen, and how far they've got since." : "Everyone who has started for this edition."}
        funnel={funnel}
        extra={comped > 0 ? [`Given a ticket without checkout: ${comped}, who aren't in the steps.`] : undefined}
        about={totals && refused ? {
          paid: (
            <ul className="list-disc pl-5">
              <li>Verification and sign-in links that failed: {totals.failedRejected} expired, already used or replaced by a newer one, and {totals.failedNoCode} incomplete</li>
              <li>Requests for one refused, such as for a mistyped address: {totals.askRefused}</li>
              <li>These count times, not people.</li>
            </ul>
          ),
          answers: (
            <>
              <RefusedFieldList {...refused} />
              <p className="mt-1">Only people signed in are counted here: we can't tell apart people without an account.</p>
            </>
          ),
          checkout: (
            <ul className="list-disc pl-5">
              <li>Came back from Stripe without paying: {totals.checkoutsCancelled} times</li>
              <li>Stripe didn't open a checkout: {totals.checkoutsFailed} times</li>
              {canSeeOrders && <li><Link to="/admin/users?ticket=pending" className="underline">See who has an unfinished checkout</Link></li>}
            </ul>
          ),
        } : canSeeOrders ? { checkout: <Link to="/admin/users?ticket=pending" className="underline">See who has an unfinished checkout</Link> } : {}}
      />
      <ReturningSection returning={returning} filters={filters} />
      <SourcesSection sources={sources} filters={filters} />
    </>
  );
}

function Total({ label, value, detail }: { label: string; value: number | string; detail?: string }) {
  return (
    <div>
      <dt className="text-sm font-medium opacity-80">{label}</dt>
      <dd className="mt-1 text-2xl font-semibold tabular-nums">{value}</dd>
      {detail && <dd className="mt-1 text-sm opacity-80">{detail}</dd>}
    </div>
  );
}
