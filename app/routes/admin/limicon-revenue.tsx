import { card } from "~/components/admin-ui";
import { formatDollars } from "~/lib/admin-forms";
import { editionFor } from "~/lib/current-edition.server";
import { getEventRevenue } from "~/lib/limicon-events.server";
import { requirePrivilege } from "~/middleware/services.server";
import type { Route } from "./+types/limicon-revenue";

export const middleware: Route.MiddlewareFunction[] = [requirePrivilege("orders")];

export function meta({}: Route.MetaArgs) {
  return [{ title: "Revenue · Limicon Events · Admin · Limicon" }];
}

export async function loader({ context, params }: Route.LoaderArgs) {
  const { services, edition } = await editionFor(context, params.year);
  return getEventRevenue(services.db(), edition.id);
}

/** An event's Revenue: tickets sold and what they took, in all and by tier. */
export default function LimiconRevenue({ loaderData }: Route.ComponentProps) {
  const { sold, revenueCents, comps, tiers } = loaderData;
  return (
    <>
      <dl className="grid gap-3 sm:grid-cols-2">
        <div className={`${card} p-4`}>
          <dt className="text-sm font-medium opacity-80">Tickets sold</dt>
          <dd className="mt-1 text-3xl font-semibold tabular-nums">{sold}</dd>
          <dd className="mt-1 text-sm opacity-80">Plus {comps} comp {comps === 1 ? "ticket" : "tickets"}</dd>
        </div>
        <div className={`${card} p-4`}>
          <dt className="text-sm font-medium opacity-80">Total amount</dt>
          <dd className="mt-1 text-3xl font-semibold tabular-nums">{formatDollars(revenueCents)}</dd>
          <dd className="mt-1 text-sm opacity-80">After coupons, before Stripe fees</dd>
        </div>
      </dl>
      <h2 id="tiers-heading" className="mt-8 mb-3 text-xl font-semibold">By ticket tier</h2>
      {tiers.length === 0 ? (
        <p>This event has no ticket tiers.</p>
      ) : (
        <div role="region" aria-labelledby="tiers-heading" tabIndex={0} className="overflow-x-auto rounded-lg border border-brand-c9dadc bg-white dark:border-brand-24363b dark:bg-brand-12201f">
          <table className="w-full text-left text-sm">
            <thead className="bg-brand-eef3f3 dark:bg-brand-16262a">
              <tr>
                <th scope="col" className="px-3 py-2 font-semibold">Tier</th>
                <th scope="col" className="px-3 py-2 text-right font-semibold">Sold</th>
                <th scope="col" className="px-3 py-2 text-right font-semibold">Amount</th>
              </tr>
            </thead>
            <tbody>
              {tiers.map((t) => (
                <tr key={t.tier ?? ""} className="border-t border-brand-e2e8e9 dark:border-brand-24363b">
                  <th scope="row" className="px-3 py-2 font-medium">{t.tier ?? "No tier"}</th>
                  <td className="px-3 py-2 text-right tabular-nums">{t.sold}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{formatDollars(t.revenueCents)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
