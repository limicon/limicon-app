import { data, Form, Link, redirect, useNavigation, useSearchParams, type ShouldRevalidateFunctionArgs } from "react-router";

import { Badge, card, formatWhen, inputClass, Notice, PageHeading, primaryButton, secondaryButton } from "~/components/admin-ui";
import { DownloadPanel, SortHeading } from "~/components/download-panel";
import { EmailStoppedFlag } from "~/components/email-stopped-flag";
import { RoleBadges, RolePicker } from "~/components/role-picker";
import { servicesContext } from "~/context";
import { formatDollars } from "~/lib/admin-forms";
import { readTeams } from "~/lib/admin-roles";
import { listRoles, setUserRoles } from "~/lib/admin-roles.server";
import { sortLink } from "~/lib/admin-tables";
import {
  ACCOUNT_FILTERS,
  askedUserSort,
  readUserFilters,
  ROLE_FILTERS,
  TICKET_FILTERS,
  USER_COLUMNS,
  USER_SORTS,
  USERS_PER_PAGE,
  withSavedSort,
  type UserSort,
} from "~/lib/admin-users";
import { listTiers } from "~/lib/admin.server";
import { getSavedSort, saveSort } from "~/lib/list-sort.server";
import { isUuid } from "~/lib/uuid";
import { listUsers, type TicketStatus } from "~/lib/admin-users.server";
import { countGuests, getOrderSummary } from "~/lib/orders.server";
import { requirePrivilege } from "~/middleware/services.server";
import type { Route } from "./+types/users";

/** Admins, and roles that see orders and money (app/lib/admin-roles.ts). Only admins change roles. */
export const middleware: Route.MiddlewareFunction[] = [requirePrivilege("admin", "orders")];

/** Resubscribing from a red flag reloads the list when its pop-up closes, not while it's open. */
export function shouldRevalidate({ formAction, defaultShouldRevalidate }: ShouldRevalidateFunctionArgs) {
  return formAction === "/admin/users/resubscribe" ? false : defaultShouldRevalidate;
}

export function meta({}: Route.MetaArgs) {
  return [{ title: "Users · Admin · Limicon" }];
}

export async function loader({ context, request }: Route.LoaderArgs) {
  const services = context.get(servicesContext);
  const { edition } = await services.membership();
  const query = new URL(request.url).searchParams;
  const db = services.db();
  const viewerId = services.viewer!.userId;
  // Opens in the order this person last used, and remembers a new one.
  const saved = await getSavedSort(db, viewerId, "admin_users");
  const sorted = withSavedSort(query, saved);
  const filters = readUserFilters(sorted);
  const asked = askedUserSort(sorted);
  if (asked && asked !== saved) await saveSort(db, viewerId, "admin_users", asked);
  const [roles, privileges] = await Promise.all([listRoles(db), services.privileges()]);
  const shared = {
    filters,
    roles: roles.map(({ key, name }) => ({ key, name })),
    isAdmin: privileges.has("admin"),
    canResubscribe: privileges.has("admin") || privileges.has("email"),
    viewerId,
    done: query.get("done"),
  };
  if (!edition) return { ...shared, year: null, users: [], total: 0, tiers: [], summary: null };
  const [{ users, total }, tiers, summary, members] = await Promise.all([
    listUsers(db, edition.id, filters),
    listTiers(db, edition.id),
    getOrderSummary(db, edition.id),
    countGuests(db, edition.id),
  ]);
  return {
    ...shared,
    year: edition.year,
    users,
    total,
    tiers: tiers.map(({ id, name }) => ({ id, name })),
    summary: { ...summary, members },
  };
}

/**
 * Sets a person's roles, and an admin's teams, from the list, for admins only. Admins can give anyone Admin but remove
 * it only from themselves, and removing any role needs a reason.
 */
export async function action({ context, request }: Route.ActionArgs) {
  const services = context.get(servicesContext);
  if (!(await services.privileges()).has("admin")) throw data("Only admins can change roles.", { status: 403 });
  const form = await request.formData();
  const profileId = form.get("profileId");
  if (!isUuid(profileId)) throw data("Not found", { status: 404 });
  const roles = form.getAll("role").filter((r): r is string => typeof r === "string");
  const reason = form.get("reason");
  const result = await setUserRoles(services.db(), profileId, roles, services.viewer!.userId, typeof reason === "string" ? reason : undefined, readTeams(form));
  if (!result.ok) return data({ problem: result.problem }, { status: 409 });
  const back = new URL(request.url).searchParams;
  back.set("done", "role");
  throw redirect(`/admin/users?${back}`);
}

/** Paid in green and incomplete in red, each with its word, so color isn't the only signal. */
const statusLook: Record<TicketStatus, { label: string; className: string }> = {
  paid: { label: "Paid", className: "bg-[#CDEBE3] text-[#0F4A3C]" },
  pending: { label: "Incomplete", className: "bg-[#F8D7D4] text-[#7A1C14]" },
  comp: { label: "Comped", className: "bg-[#D6E6F5] text-[#173A5C]" },
  refunded: { label: "Refunded", className: "bg-brand-e2e8e9 text-brand-2f4447" },
};

/**
 * Everyone with an account, searchable, filterable and sortable, and downloadable with a checkbox
 * per column. "Include ticket info" adds this edition's ticket and order; it lives in the address
 * (`tickets=1`), so sorting, filtering and paging keep it. It opens in the order last used.
 */
export default function AdminUsers({ loaderData, actionData }: Route.ComponentProps) {
  const { users, total, filters, year, roles, isAdmin, canResubscribe, viewerId, done, tiers, summary } = loaderData;
  const roleFilters = [...ROLE_FILTERS, ...roles.map((r) => ({ value: `r:${r.key}`, label: `Role: ${r.name}` }))];
  const [params, setParams] = useSearchParams();
  // Follows the address being loaded, so the checkbox and columns change at once.
  const { location: loading } = useNavigation();
  const shown = loading?.pathname === "/admin/users" ? new URLSearchParams(loading.search) : params;
  const showTickets = shown.get("tickets") === "1";
  const filterParams = new URLSearchParams(params);
  filterParams.delete("tickets");
  const toggleTickets = (on: boolean) =>
    setParams(
      (current) => {
        const next = new URLSearchParams(current);
        if (on) next.set("tickets", "1");
        else next.delete("tickets");
        return next;
      },
      { replace: true, preventScrollReset: true },
    );
  const pages = Math.max(1, Math.ceil(total / USERS_PER_PAGE));
  const pageLink = (page: number) => {
    const next = new URLSearchParams(params);
    next.set("page", String(page));
    return `?${next}`;
  };
  const heading = (key: UserSort, label: string) => {
    const link = new URLSearchParams(params);
    link.delete("page");
    return (
      <SortHeading
        label={label}
        href={sortLink(link, key, filters, USER_SORTS.find((s) => s.value === key)!.dir)}
        active={filters.sort === key}
        dir={filters.dir}
      />
    );
  };
  const quick = (ticket: string) => `/admin/users?ticket=${ticket}${showTickets ? "&tickets=1" : ""}`;

  return (
    <>
      <PageHeading title="Users">
        <p>
          Everyone with an account. Check Include ticket info to add their Limicon {year ?? ""} ticket and order. Filter to
          active members, alumni or incomplete checkouts; click a heading to sort by it, and again to reverse.
          {isAdmin && " Open someone to change their name or account, or to keep notes. Change roles with Change in the Role column."}
        </p>
      </PageHeading>

      {summary && (
        <dl className="mb-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Stat label="Active members" value={summary.members} detail="Paid and comped tickets" to={quick("holder")} />
          <Stat label="Tickets purchased" value={summary.ticketsPurchased} detail="Paid, not counting comps" to={quick("paid")} />
          <Stat label="Revenue" value={formatDollars(summary.revenueCents)} detail="Before Stripe fees" />
          <Stat label="Incomplete checkouts" value={summary.incomplete} detail="Started and not paid" to={quick("pending")} tone={summary.incomplete ? "problem" : undefined} />
        </dl>
      )}

      {isAdmin && (
        <div className="mb-5 flex flex-wrap gap-3">
          <Link to="/admin/roles/new" className={primaryButton}>+ Add role</Link>
          <Link to="/admin/team" className={secondaryButton}>See roles and who holds them</Link>
        </div>
      )}
      {done === "role" && !actionData && <Notice>Roles saved. They apply the next time the person opens a page.</Notice>}
      {actionData?.problem && <Notice tone="problem">{actionData.problem}</Notice>}

      <Form
        method="get"
        role="search"
        className="mb-5 flex flex-wrap items-end gap-3"
        key={`${filterParams} ${filters.sort} ${filters.dir}`}
        onChange={(event) => {
          // Filtering keeps a reversed order; picking another sort starts in that sort's own direction.
          const dir = event.currentTarget.elements.namedItem("dir") as HTMLInputElement;
          const picked = event.target as unknown as HTMLSelectElement;
          if (picked.name === "sort") dir.disabled = picked.value !== filters.sort;
        }}
      >
        <input type="hidden" name="dir" value={filters.dir} />
        {showTickets && <input type="hidden" name="tickets" value="1" />}
        <div className="w-full sm:w-auto sm:min-w-64 sm:flex-1">
          <label htmlFor="q" className="block text-sm font-medium">Name or email</label>
          <input id="q" name="q" type="search" defaultValue={filters.q} className={`${inputClass} mt-1`} />
        </div>
        <Select name="ticket" label="Members" options={TICKET_FILTERS} value={filters.ticket} />
        <Select name="tier" label="Ticket" options={[{ value: "", label: "All tickets" }, ...tiers.map((t) => ({ value: String(t.id), label: t.name }))]} value={filters.tier ? String(filters.tier) : ""} />
        <Select name="role" label="Role" options={roleFilters} value={filters.role} />
        <Select name="account" label="Account" options={ACCOUNT_FILTERS} value={filters.account} />
        <Select name="sort" label="Sort" options={USER_SORTS} value={filters.sort} />
        <div className="flex items-end gap-2">
          <button type="submit" className={secondaryButton}>Filter</button>
          <Link to={showTickets ? "/admin/users?tickets=1" : "/admin/users"} className="px-1 py-1.5 text-sm underline">Clear</Link>
        </div>
      </Form>

      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm" role="status">
          {total} {total === 1 ? "person" : "people"}
          {pages > 1 ? ` · page ${filters.page} of ${pages}` : ""}
          {filters.ticket === "pending" && total > 0 ? " who didn't finish paying. Email them to follow up." : ""}
        </p>
        <div className="flex flex-wrap items-center gap-4">
          <label className="flex items-center gap-2 text-sm font-medium">
            <input type="checkbox" checked={showTickets} onChange={(event) => toggleTickets(event.target.checked)} className="size-4" />
            Include ticket info
          </label>
          <DownloadPanel action="/admin/users.csv" columns={USER_COLUMNS} params={filterParams} what="users" />
        </div>
      </div>

      {users.length === 0 ? (
        <p>Nobody matches.</p>
      ) : (
        <div className="overflow-x-auto rounded-lg border border-brand-c9dadc bg-white dark:border-brand-24363b dark:bg-brand-12201f">
          <table className="w-full text-left text-sm">
            <thead className="bg-brand-eef3f3 dark:bg-brand-16262a">
              <tr>
                {heading(filters.sort === "last" ? "last" : "first", filters.sort === "last" ? "Name (last name)" : "Name")}
                <th scope="col" className="px-3 py-2 font-semibold">Role</th>
                {heading("email", "Email")}
                {heading("newest", "Date joined")}
                {heading("signin", "Last signed in")}
                {showTickets && (
                  <>
                    {heading("ticket", "Ticket")}
                    {heading("price", "Price")}
                    {heading("ordered", "Order date")}
                  </>
                )}
              </tr>
            </thead>
            <tbody>
              {users.map((user) => (
                <tr key={user.id} className="border-t border-brand-e2e8e9 dark:border-brand-24363b">
                  <td className="px-3 py-2">
                    {isAdmin ? (
                      <Link to={`/admin/users/${user.id}`} className="font-semibold underline">
                        {user.name ?? user.email ?? "Unknown"}
                      </Link>
                    ) : (
                      <span className="font-semibold">{user.name ?? user.email ?? "Unknown"}</span>
                    )}
                    <span className="flex flex-wrap gap-1">
                      {user.alumni && <Badge tone="gray">Alumni</Badge>}
                      {user.deactivatedAt && <Badge tone="gray">Deactivated</Badge>}
                    </span>
                  </td>
                  <td className="px-3 py-2">
                    {isAdmin ? (
                      <RolePicker profileId={user.id} person={user.name ?? user.email ?? "this person"} current={user.permissions} teams={user.teams} roles={roles} isSelf={user.id === viewerId} compact />
                    ) : (
                      <RoleBadges current={user.permissions} teams={user.teams} roles={roles} />
                    )}
                    {user.hostedSessions > 0 && <span className="mt-1 block"><Badge tone="gray">Host ({user.hostedSessions})</Badge></span>}
                  </td>
                  <td className="px-3 py-2">
                    {user.email ? <a href={`mailto:${user.email}`} className="block min-w-52 break-all hover:underline">{user.email}</a> : "—"}
                    {user.email && user.emailStopped.length > 0 && (
                      <span className="mt-1 block">
                        <EmailStoppedFlag email={user.email} person={user.name ?? user.email} stopped={user.emailStopped} canChange={canResubscribe} />
                      </span>
                    )}
                  </td>
                  <td className="px-3 py-2 whitespace-nowrap">{formatWhen(user.joinedAt)}</td>
                  <td className="px-3 py-2 whitespace-nowrap">{user.lastSignInAt ? formatWhen(user.lastSignInAt) : "—"}</td>
                  {showTickets && (
                    <>
                      <td className="px-3 py-2">
                        {user.ticketStatus ? (
                          <>
                            <span className={`inline-block rounded-full px-2.5 py-0.5 text-xs font-semibold whitespace-nowrap ${statusLook[user.ticketStatus].className}`}>
                              {statusLook[user.ticketStatus].label}
                            </span>
                            {user.tier && <span className="ml-1 opacity-80">{user.tier}</span>}
                          </>
                        ) : (
                          <span className="opacity-75">None</span>
                        )}
                      </td>
                      <td className="px-3 py-2 tabular-nums">
                        {user.ticketStatus === "comp" ? "Comped" : user.amountCents !== null && user.ticketStatus ? formatDollars(user.amountCents) : "—"}
                      </td>
                      <td className="px-3 py-2 whitespace-nowrap">{user.orderedAt && user.ticketStatus ? formatWhen(user.orderedAt) : "—"}</td>
                    </>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {pages > 1 && (
        <nav aria-label="Pages" className="mt-4 flex items-center gap-3 text-sm">
          {filters.page > 1 && <Link to={pageLink(filters.page - 1)} className="underline">Previous</Link>}
          {filters.page < pages && <Link to={pageLink(filters.page + 1)} className="underline">Next</Link>}
        </nav>
      )}
    </>
  );
}

function Stat({ label, value, detail, to, tone }: { label: string; value: number | string; detail?: string; to?: string; tone?: "problem" }) {
  return (
    <div className={`${card} p-4`}>
      <dt className="text-sm font-medium opacity-80">{to ? <Link to={to} className="underline">{label}</Link> : label}</dt>
      <dd className={`mt-1 text-3xl font-semibold tabular-nums ${tone === "problem" ? "text-[#B3261E] dark:text-[#F4B7B0]" : ""}`}>{value}</dd>
      {detail && <dd className="mt-1 text-sm opacity-80">{detail}</dd>}
    </div>
  );
}

function Select({
  name,
  label,
  options,
  value,
}: {
  name: string;
  label: string;
  options: readonly { value: string; label: string }[];
  value: string;
}) {
  return (
    <div>
      <label htmlFor={name} className="block text-sm font-medium">{label}</label>
      <select id={name} name={name} defaultValue={value} className={`${inputClass} mt-1`}>
        {options.map((option) => (
          <option key={option.value} value={option.value}>{option.label}</option>
        ))}
      </select>
    </div>
  );
}
