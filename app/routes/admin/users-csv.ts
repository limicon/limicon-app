import { data } from "react-router";

import { servicesContext } from "~/context";
import { toCsv } from "~/lib/admin-forms";
import { pickColumns } from "~/lib/admin-tables";
import { readUserFilters, USER_COLUMNS, type UserColumn } from "~/lib/admin-users";
import { listUsers, type TicketStatus, type UserRow } from "~/lib/admin-users.server";
import { requireAdmin, requirePrivilege } from "~/middleware/services.server";
import type { Route } from "./+types/users-csv";

export const middleware: Route.MiddlewareFunction[] = [requireAdmin, requirePrivilege("admin", "orders")];

const STATUS: Record<TicketStatus, string> = { paid: "Paid", pending: "Incomplete", comp: "Comped", refunded: "Refunded" };

/**
 * The Users page as a spreadsheet (ADM-2), with only the columns ticked: every account, or only
 * the rows the page's filters show when "filtered" is ticked.
 */
export async function loader({ context, request }: Route.LoaderArgs) {
  const services = context.get(servicesContext);
  const { edition } = await services.membership();
  if (!edition) throw data("No Limicon edition is set up yet.", { status: 409 });
  const url = new URL(request.url);
  const query = url.searchParams;
  const columns = pickColumns(USER_COLUMNS, query);
  const filters = readUserFilters(query.get("filtered") === "1" ? query : new URLSearchParams({ sort: query.get("sort") ?? "" }));
  const { users } = await listUsers(services.db(), edition.id, filters, null);
  const cell: Record<UserColumn, (u: UserRow) => unknown> = {
    firstName: (u) => u.firstName,
    lastName: (u) => u.lastName,
    email: (u) => u.email,
    address: (u) => u.address,
    status: (u) => (u.ticketStatus ? STATUS[u.ticketStatus] : "None"),
    ticket: (u) => u.tier,
    price: (u) => (u.ticketStatus === "comp" ? "Comped" : u.ticketStatus && u.amountCents !== null ? (u.amountCents / 100).toFixed(2) : ""),
    ordered: (u) => (u.ticketStatus ? u.orderedAt : null),
    alumni: (u) => (u.alumni ? "Yes" : "No"),
    roles: (u) => u.permissions.join(" "),
    hosted: (u) => u.hostedSessions,
    joined: (u) => u.joinedAt,
    signin: (u) => u.lastSignInAt,
    deactivated: (u) => u.deactivatedAt,
    profile: (u) => `${url.origin}/admin/users/${u.id}`,
  };
  const label = (key: UserColumn, fallback: string) =>
    ({
      status: `${edition.year} ticket status`,
      price: "Price (USD)",
      ordered: "Order date (UTC)",
      hosted: `Sessions hosted in ${edition.year}`,
      joined: "Joined (UTC)",
      signin: "Last sign-in (UTC)",
      deactivated: "Deactivated (UTC)",
    })[key as string] ?? fallback;
  const csv = toCsv(
    columns.map((c) => label(c.key, c.label)),
    users.map((u) => columns.map((c) => cell[c.key](u))),
  );
  return new Response(csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="limicon-${edition.year}-users.csv"`,
      "Cache-Control": "no-store",
    },
  });
}
