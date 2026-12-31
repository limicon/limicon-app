import { Link } from "react-router";

import { formatWhen } from "~/components/admin-ui";
import { formatDollars } from "~/lib/admin-forms";
import { editionFor } from "~/lib/current-edition.server";
import { listEventGuests } from "~/lib/limicon-events.server";
import { requirePrivilege } from "~/middleware/services.server";
import type { Route } from "./+types/limicon-guests";

/** The Users page's privileges, since it names the same people. */
export const middleware: Route.MiddlewareFunction[] = [requirePrivilege("admin", "orders")];

export function meta({}: Route.MetaArgs) {
  return [{ title: "Guests · Limicon Events · Admin · Limicon" }];
}

export async function loader({ context, params }: Route.LoaderArgs) {
  const { services, edition } = await editionFor(context, params.year);
  const [guests, privileges] = await Promise.all([listEventGuests(services.db(), edition.id), services.privileges()]);
  const showMoney = privileges.has("orders");
  return { showMoney, guests: showMoney ? guests : guests.map((g) => ({ ...g, paidCents: 0 })) };
}

/** An event's Guests: everyone with a ticket, comp tickets marked. */
export default function LimiconGuests({ loaderData }: Route.ComponentProps) {
  const { guests, showMoney } = loaderData;
  const comps = guests.filter((g) => g.status === "comp").length;
  if (guests.length === 0) return <p>Nobody has a ticket yet.</p>;
  return (
    <>
      <p className="mb-3">
        {guests.length} {guests.length === 1 ? "guest" : "guests"}: {guests.length - comps} bought a ticket, {comps} got a comp ticket.
      </p>
      <div className="overflow-x-auto rounded-lg border border-brand-c9dadc bg-white dark:border-brand-24363b dark:bg-brand-12201f">
        <table className="w-full text-left text-sm">
          <thead className="bg-brand-eef3f3 dark:bg-brand-16262a">
            <tr>
              <th scope="col" className="px-3 py-2 font-semibold">Name</th>
              <th scope="col" className="px-3 py-2 font-semibold">Email</th>
              <th scope="col" className="px-3 py-2 font-semibold">Ticket</th>
              {showMoney && <th scope="col" className="px-3 py-2 text-right font-semibold">Paid</th>}
              <th scope="col" className="px-3 py-2 font-semibold">When</th>
            </tr>
          </thead>
          <tbody>
            {guests.map((g) => (
              <tr key={g.profileId} className="border-t border-brand-e2e8e9 dark:border-brand-24363b">
                <td className="px-3 py-2">
                  <Link to={`/admin/users/${g.profileId}`} className="font-semibold underline">{g.name ?? g.email ?? "Unknown"}</Link>
                </td>
                <td className="px-3 py-2 min-w-52 break-all">{g.email && <a href={`mailto:${g.email}`} className="underline">{g.email}</a>}</td>
                <td className="px-3 py-2">{g.tier ?? "No tier"}{!showMoney && g.status === "comp" && " (comp)"}</td>
                {showMoney && <td className="px-3 py-2 text-right tabular-nums">{g.status === "comp" ? "Comped" : formatDollars(g.paidCents)}</td>}
                <td className="px-3 py-2 whitespace-nowrap">{formatWhen(g.at)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
