import { Form, Link } from "react-router";

import { card, formatWhen, secondaryButton } from "~/components/admin-ui";
import { ConfirmButton } from "~/components/confirm-button";
import { WeeklyChart } from "~/components/weekly-chart";
import { formatDollars } from "~/lib/admin-forms";
import type { IncompleteOrder, OverviewPage, OverviewTotals, RecentBuyer, UnconnectedOrder } from "~/lib/admin.server";
import type { LayoutCounts } from "~/lib/schedule-layout.server";

/** Where the numbers link: the console's own pages for the current event, or an event's tabs. A missing one isn't a link. */
export type OverviewLinks = { holders?: string; revenue?: string; pending?: string; published?: string; drafts?: string };

export const CURRENT_LINKS: OverviewLinks = {
  holders: "/admin/users?ticket=holder",
  revenue: "/admin/users?ticket=paid",
  pending: "/admin/users?ticket=pending",
  published: "/admin/sessions?show=published",
  drafts: "/admin/sessions?show=drafts",
};

/** How an event is going: the console's front page for the current one, and each event's Overview tab. */
export function OverviewSections({ page, year, links }: { page: OverviewPage; year: number; links: OverviewLinks }) {
  const { overview, purchases, canSeeOrders, layouts } = page;
  const { totals, thisWeek, recentBuyers, incomplete, unconnected } = overview;
  return (
    <>
      <section aria-labelledby="totals-heading">
        <h2 id="totals-heading" className="text-xl font-semibold">Totals</h2>
        <TotalsRow totals={totals} pendingInvitations={overview.pendingInvitations} showMoney={canSeeOrders} links={links} />
      </section>

      {canSeeOrders && unconnected.length > 0 && <Unconnected orders={unconnected} />}
      {canSeeOrders && <IncompletePurchases orders={incomplete} link={links.pending} />}

      <section aria-labelledby="week-heading" className="mt-6">
        <details className="group">
          <summary className="flex cursor-pointer list-none flex-wrap items-baseline gap-x-3 [&::-webkit-details-marker]:hidden">
            <h2 id="week-heading" className="text-xl font-semibold">
              <span aria-hidden="true" className="inline-block transition-transform group-open:rotate-90">▸</span> This week
            </h2>
            <span className="text-sm opacity-80">
              The last 7 days · {purchases} {purchases === 1 ? "purchase" : "purchases"}{canSeeOrders && " · open to see who"}
            </span>
          </summary>
          {canSeeOrders ? <BuyerList buyers={recentBuyers} /> : <p className="mt-3 text-sm">Your admin role doesn't include buyers' names.</p>}
        </details>
        <TotalsRow totals={thisWeek} showMoney={canSeeOrders} links={links} />
      </section>

      <div className="mt-6 grid gap-4">
        <WeeklyChart
          title="Registrations by week"
          note={`last 12 weeks · ${overview.weekly.reduce((sum, week) => sum + week.tickets, 0)} in all`}
          unit="Registrations"
          weeks={overview.weekly.map(({ weekOf, tickets }) => ({ weekOf, count: tickets }))}
          last="This week"
        />
      </div>

      <section aria-labelledby="sessions-heading" className="mt-10">
        <h2 id="sessions-heading" className="text-xl font-semibold">Sessions</h2>
        <dl className="mt-3 grid gap-3 sm:grid-cols-3">
          <Stat label={`On the ${year} calendar`} value={overview.sessions.published} to={links.published} />
          <Stat label="Drafts" value={overview.sessions.drafts} to={links.drafts} />
          <Stat label="Hosts" value={overview.sessions.hosts} />
        </dl>
      </section>

      {layouts && <ScheduleLayouts counts={layouts} />}
    </>
  );
}

function TotalsRow({ totals, pendingInvitations, showMoney, links }: { totals: OverviewTotals; pendingInvitations?: number; showMoney: boolean; links: OverviewLinks }) {
  return (
    <dl className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
      <Stat label="Ticket holders" value={totals.ticketHolders} detail={`${totals.paid} paid · ${totals.comp} comp`} to={links.holders} />
      {showMoney ? (
        <Stat label="Ticket revenue" value={formatDollars(totals.revenueCents)} detail="Before Stripe fees" to={links.revenue} />
      ) : (
        <Stat label="Ticket revenue" value="—" detail="Not in your admin role" />
      )}
      <Stat label="Accounts" value={totals.accounts} to="/admin/users" />
      <Stat
        label="Admins"
        value={totals.admins}
        detail={pendingInvitations === undefined ? undefined : pendingInvitations ? `${pendingInvitations} invited, not yet signed in` : "No invitations waiting"}
        to="/admin/team"
      />
    </dl>
  );
}

/**
 * People who paid and have no ticket yet, so an admin can help them connect an email, and payments
 * by someone who already had a ticket, to refund. Shown only while there are any.
 */
function Unconnected({ orders }: { orders: UnconnectedOrder[] }) {
  return (
    <section aria-labelledby="unconnected-heading" className="mt-6 rounded-lg border border-[#C9A227] bg-[#FFF8E1] p-4 dark:bg-[#3A3214]">
      <h2 id="unconnected-heading" className="text-xl font-semibold">⚠ Paid, but no ticket yet ({orders.length})</h2>
      <p className="mt-1 max-w-[80ch] text-sm">
        Not connected means they've paid but haven't verified an email. We email the address they gave Stripe a link to finish, after 15 minutes and again
        after a day. Paid twice means they already had a ticket: refund them in Stripe, then mark it here.
      </p>
      <div className="mt-3 overflow-x-auto rounded-lg border border-[#C9A227] bg-white dark:bg-brand-12201f">
        <table className="w-full text-left text-sm">
          <thead className="bg-[#FFF8E1] dark:bg-[#3A3214]">
            <tr>
              {["Name", "Email", "Ticket", "Paid", "When", "What happened", "Refund"].map((label) => <th key={label} scope="col" className="px-3 py-2 font-semibold">{label}</th>)}
            </tr>
          </thead>
          <tbody>
            {orders.map((o) => (
              <tr key={o.orderId} className="border-t border-brand-e2e8e9 dark:border-brand-24363b">
                <td className="px-3 py-2 font-semibold">{o.paidTwice ? <Link to={`/admin/users/${o.paidTwice}`} className="underline">{o.name}</Link> : o.name}</td>
                <td className="px-3 py-2 min-w-52 break-all">{o.email && <a href={`mailto:${o.email}`} className="underline">{o.email}</a>}</td>
                <td className="px-3 py-2">{o.tier ?? "No tier"}</td>
                <td className="px-3 py-2 tabular-nums">{formatDollars(o.amountCents)}</td>
                <td className="px-3 py-2 whitespace-nowrap">{formatWhen(o.paidAt, { dateStyle: "medium", timeStyle: "short" })} UTC</td>
                <td className="px-3 py-2">{o.paidTwice ? "Paid twice" : "Not connected"}</td>
                <td className="px-3 py-2">
                  <Form method="post" preventScrollReset>
                    <ConfirmButton
                      message={`Mark ${o.name}'s ${formatDollars(o.amountCents)} as refunded? This doesn't refund it: do that in Stripe first.`}
                      name="refunded" value={o.orderId} aria-label={`Mark ${o.name}'s payment refunded`} className={`${secondaryButton} whitespace-nowrap`}
                    >
                      Mark refunded
                    </ConfirmButton>
                  </Form>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

/** Checkouts people started and didn't finish, newest first, so an admin can follow up. */
function IncompletePurchases({ orders, link }: { orders: IncompleteOrder[]; link?: string }) {
  return (
    <section aria-labelledby="incomplete-heading" className={`mt-6 rounded-lg border p-4 ${orders.length ? "border-[#E8B4B0] bg-[#FCEDEC] dark:bg-[#2A1513]" : "border-brand-c9dadc bg-white dark:border-brand-24363b dark:bg-brand-12201f"}`}>
      <div className="flex flex-wrap items-baseline gap-x-3">
        <h2 id="incomplete-heading" className="text-xl font-semibold">
          {orders.length ? `⚠ ${orders.length} incomplete ${orders.length === 1 ? "purchase" : "purchases"}` : "Incomplete purchases"}
        </h2>
        {orders.length > 0 && link && (
          <Link to={link} className="text-sm underline">See them in Users</Link>
        )}
      </div>
      {orders.length === 0 ? (
        <p className="mt-2 text-sm">None. Everyone who started buying a ticket finished.</p>
      ) : (
        <>
          <p className="mt-1 text-sm">These people started buying a ticket and didn't finish paying. Email them to follow up. People without an account aren't here: they give no email until they've paid.</p>
          <div className="mt-3 overflow-x-auto rounded-lg border border-[#E8B4B0] bg-white dark:bg-brand-12201f">
            <table className="w-full text-left text-sm">
              <thead className="bg-[#FCEDEC] dark:bg-[#2A1513]">
                <tr>
                  <th scope="col" className="px-3 py-2 font-semibold">Name</th>
                  <th scope="col" className="px-3 py-2 font-semibold">Email</th>
                  <th scope="col" className="px-3 py-2 font-semibold">Ticket</th>
                  <th scope="col" className="px-3 py-2 text-right font-semibold">Price</th>
                  <th scope="col" className="px-3 py-2 font-semibold">Started</th>
                </tr>
              </thead>
              <tbody>
                {orders.map((o) => (
                  <tr key={o.orderId} className="border-t border-[#F3D3D0] dark:border-[#3A2220]">
                    <td className="px-3 py-2">
                      <Link to={`/admin/users/${o.profileId}`} className="font-semibold underline">{o.name ?? o.email ?? "Unknown"}</Link>
                    </td>
                    <td className="px-3 py-2 min-w-52 break-all">{o.email && <a href={`mailto:${o.email}`} className="underline">{o.email}</a>}</td>
                    <td className="px-3 py-2">{o.tier ?? "No tier"}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{formatDollars(o.amountCents)}</td>
                    <td className="px-3 py-2 whitespace-nowrap">{formatWhen(o.startedAt, { dateStyle: "medium", timeStyle: "short" })} UTC</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </section>
  );
}

/** Who bought in the last 7 days, newest first, so an admin can reach out. */
function BuyerList({ buyers }: { buyers: RecentBuyer[] }) {
  if (buyers.length === 0) return <p className="mt-3 text-sm">Nobody has bought a ticket in the last 7 days.</p>;
  return (
    <div className="mt-3 mb-4 overflow-x-auto rounded-lg border border-brand-c9dadc bg-white dark:border-brand-24363b dark:bg-brand-12201f">
      <table className="w-full text-left text-sm">
        <thead className="bg-brand-eef3f3 dark:bg-brand-16262a">
          <tr>
            <th scope="col" className="px-3 py-2 font-semibold">Name</th>
            <th scope="col" className="px-3 py-2 font-semibold">Email</th>
            <th scope="col" className="px-3 py-2 font-semibold">Ticket</th>
            <th scope="col" className="px-3 py-2 text-right font-semibold">Price</th>
            <th scope="col" className="px-3 py-2 font-semibold">When</th>
          </tr>
        </thead>
        <tbody>
          {buyers.map((b) => (
            <tr key={b.orderId} className="border-t border-brand-e2e8e9 dark:border-brand-24363b">
              <td className="px-3 py-2">
                <Link to={`/admin/users/${b.profileId}`} className="font-semibold underline">{b.name ?? b.email ?? "Unknown"}</Link>
              </td>
              <td className="px-3 py-2 min-w-52 break-all">{b.email && <a href={`mailto:${b.email}`} className="underline">{b.email}</a>}</td>
              <td className="px-3 py-2">{b.tier ?? "No tier"}</td>
              <td className="px-3 py-2 text-right tabular-nums">{b.status === "comp" ? "Comped" : formatDollars(b.amountCents)}</td>
              <td className="px-3 py-2 whitespace-nowrap">{formatWhen(b.at, { dateStyle: "medium", timeStyle: "short" })} UTC</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Which schedule layout members open on: the one each last picked (CAL-1). */
function ScheduleLayouts({ counts }: { counts: LayoutCounts }) {
  return (
    <section aria-labelledby="layouts-heading" className="mt-10">
      <h2 id="layouts-heading" className="text-xl font-semibold">Schedule views</h2>
      <p className="mt-1 text-sm">How many members have each layout as their default: the one they last picked on the schedule.</p>
      <dl className="mt-3 grid gap-3 sm:grid-cols-3">
        <Stat label="List" value={counts.list} detail={`Plus ${counts.unpicked} who haven't picked, and see List`} />
        <Stat label="3 Day" value={counts["3day"]} />
        <Stat label="Monthly" value={counts.month} />
      </dl>
    </section>
  );
}

function Stat({ label, value, detail, to }: { label: string; value: number | string; detail?: string; to?: string }) {
  const body = (
    <>
      <dt className="text-sm font-medium opacity-80">{label}</dt>
      <dd className="mt-1 text-3xl font-semibold tabular-nums">{value}</dd>
      {detail && <dd className="mt-1 text-sm opacity-80">{detail}</dd>}
    </>
  );
  return (
    <div className={`${card} p-4`}>
      {to ? (
        <Link to={to} className="block hover:underline">
          {body}
        </Link>
      ) : (
        body
      )}
    </div>
  );
}
