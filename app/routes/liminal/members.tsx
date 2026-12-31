import { data, Form, redirect, useNavigation, useSubmit } from "react-router";

import { servicesContext } from "~/context";
import { canSetRole, MEMBER_FILTERS, MEMBER_SORTS, readMemberQuery, roleName, type LiminalAccess, type LiminalRole } from "~/lib/liminal";
import { getLiminalRole, listLiminalMembers, requireLiminalAccount, setLiminalRole, type LiminalMember } from "~/lib/liminal.server";
import { openSort } from "~/lib/list-sort.server";
import type { Route } from "./+types/members";

export function meta({}: Route.MetaArgs) {
  return [{ title: "Members · Liminal Calendar" }];
}

/** The Liminal Calendar Manager and Limicon admins only (LIM-13). */
async function requireManager(context: Route.LoaderArgs["context"], request: Request) {
  const services = context.get(servicesContext);
  const access = await requireLiminalAccount(services, request);
  if (!access.canManage) throw data("Only the Liminal Calendar Manager can open this page.", { status: 403 });
  return { services, access };
}

const LIMIT = 1000;

export async function loader({ request, context }: Route.LoaderArgs) {
  const { services, access } = await requireManager(context, request);
  const params = new URL(request.url).searchParams;
  const sort = await openSort(services.db(), access.userId, "liminal_members", MEMBER_SORTS.map(({ value }) => value), params.get("sort"));
  const query = { ...readMemberQuery(params), sort };
  const members = await listLiminalMembers(services.db(), query, LIMIT);
  return { members, query, access, changed: params.get("changed"), full: members.length === LIMIT };
}

export async function action({ request, context }: Route.ActionArgs) {
  const { services, access } = await requireManager(context, request);
  const form = await request.formData();
  const profileId = String(form.get("profileId") ?? "");
  const raw = String(form.get("role") ?? "");
  const next: LiminalRole = raw === "host" || raw === "manager" ? raw : null;
  const current = await getLiminalRole(services.db(), profileId);
  if (current === undefined) throw data("No such account", { status: 404 });
  if (current !== next) {
    if (!canSetRole(access, current, next)) throw data("You can't make that change.", { status: 403 });
    await setLiminalRole(services.db(), profileId, next);
  }
  // Back to the same search, sort and filter.
  const { q, sort, role } = readMemberQuery(new URL(request.url).searchParams);
  const back = new URLSearchParams({ q, sort, role });
  back.set("changed", `${String(form.get("name") ?? "Their")}'s role is now ${roleName(next)}.`);
  throw redirect(`/liminal/members?${back}`);
}

/**
 * View members (LIM-13): every account on Liminal Calendar, when it joined and its role, with
 * search, sort and a role filter, for moving people between member and host. These roles give
 * nothing on Limicon.
 */
export default function LiminalMembers({ loaderData }: Route.ComponentProps) {
  const { members, query, access, changed, full } = loaderData;
  const submit = useSubmit();
  const control = "rounded-lg border border-[#CBB9DD] bg-white px-3 py-2 dark:border-[#4A3A58] dark:bg-[#211829]";
  return (
    <main className="mx-auto max-w-5xl px-4 py-8">
      <h1 className="text-3xl font-semibold">Members</h1>
      <p className="mt-2 max-w-3xl">
        Everyone with an account is a member and can RSVP. Hosts can also edit the events they host. Anyone who hosts at Limicon becomes a host
        automatically. These roles have no effect on Limicon.
      </p>
      {changed && (
        <p role="status" className="mt-4 rounded-lg border border-[#9CCFBF] bg-[#E6F5EF] p-3 text-[#0F4A3C]">
          {changed}
        </p>
      )}

      <Form method="get" role="search" className="mt-6 grid gap-3 sm:grid-cols-[1fr_auto_auto_auto] sm:items-end" onChange={(event) => {
        // Sorting and filtering apply straight away; the search waits for Enter or the button.
        if ((event.target as HTMLElement).tagName === "SELECT") submit(event.currentTarget);
      }}>
        <div>
          <label htmlFor="q" className="block text-sm font-medium">
            Search by name
          </label>
          <input id="q" name="q" type="search" defaultValue={query.q} className={`mt-1 w-full ${control}`} />
        </div>
        <div>
          <label htmlFor="sort" className="block text-sm font-medium">
            Sort by
          </label>
          <select id="sort" name="sort" defaultValue={query.sort} className={`mt-1 ${control}`}>
            {MEMBER_SORTS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="role" className="block text-sm font-medium">
            Show
          </label>
          <select id="role" name="role" defaultValue={query.role} className={`mt-1 ${control}`}>
            {MEMBER_FILTERS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </div>
        <button type="submit" className="rounded-lg border border-[#3E2A57] px-4 py-2 font-semibold dark:border-[#CBB9DD]">
          Search
        </button>
      </Form>

      <p className="mt-4 text-sm" aria-live="polite">
        {members.length === 0 ? "No one matches." : `${members.length}${full ? "+" : ""} ${members.length === 1 ? "person" : "people"}`}
        {full && ". Search to narrow the list."}
      </p>
      {members.length > 0 && <MembersChart members={members} access={access} />}
    </main>
  );
}

function MembersChart({ members, access }: { members: LiminalMember[]; access: LiminalAccess }) {
  const cell = "border-b border-[#E1D5EC] px-3 py-2 text-left align-middle dark:border-[#3A2D47]";
  const joined = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric" });
  return (
    // Relative, so the role pickers' hidden labels scroll with the table instead of widening the page.
    <div className="relative mt-3 overflow-x-auto rounded-lg border border-[#E1D5EC] bg-white dark:border-[#3A2D47] dark:bg-[#211829]">
      <table className="w-full border-collapse text-sm">
        <caption className="sr-only">Liminal Calendar's members, with when they joined and their role</caption>
        <thead className="bg-[#F1EAF8] dark:bg-[#33263F]">
          <tr>
            <th scope="col" className={cell}>
              Name
            </th>
            <th scope="col" className={cell}>
              Joined
            </th>
            <th scope="col" className={cell}>
              Role
            </th>
            <th scope="col" className={cell}>
              Change role
            </th>
          </tr>
        </thead>
        <tbody>
          {members.map((member) => (
            <tr key={member.id}>
              <th scope="row" className={`${cell} font-medium`}>
                {member.name}
                <span className="block text-xs font-normal opacity-70">{member.email}</span>
              </th>
              <td className={cell}>{joined.format(new Date(member.joinedAt))}</td>
              <td className={cell}>{roleName(member.role)}</td>
              <td className={cell}>
                <RoleChanger member={member} access={access} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function RoleChanger({ member, access }: { member: LiminalMember; access: LiminalAccess }) {
  const busy = useNavigation().state !== "idle";
  const roles: LiminalRole[] = [null, "host", "manager"];
  const choices = roles.filter((role) => role === member.role || canSetRole(access, member.role, role));
  if (choices.length < 2) return <span className="opacity-70">Only Limicon admins can change this</span>;
  return (
    <Form method="post" className="flex items-center gap-2">
      <input type="hidden" name="profileId" value={member.id} />
      <input type="hidden" name="name" value={member.name} />
      <label className="sr-only" htmlFor={`role-${member.id}`}>
        New role for {member.name}
      </label>
      <select id={`role-${member.id}`} name="role" defaultValue={member.role ?? ""} className="rounded-lg border border-[#CBB9DD] bg-white px-2 py-1 dark:border-[#4A3A58] dark:bg-[#17111D]">
        {choices.map((role) => (
          <option key={String(role)} value={role ?? ""}>
            {roleName(role)}
          </option>
        ))}
      </select>
      <button type="submit" disabled={busy} className="rounded-lg bg-[#3E2A57] px-3 py-1 font-semibold text-white disabled:opacity-60 dark:bg-[#E4D6F3] dark:text-[#3E2A57]">
        Save
      </button>
    </Form>
  );
}
