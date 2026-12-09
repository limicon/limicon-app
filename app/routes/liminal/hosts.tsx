import { data, Form, redirect, useNavigation } from "react-router";

import { servicesContext } from "~/context";
import { canSetRole, type LiminalAccess, type LiminalRole } from "~/lib/liminal";
import { findLiminalPeople, getLiminalRole, listLiminalRoles, requireLiminalAccount, setLiminalRole, type LiminalPerson } from "~/lib/liminal.server";
import type { Route } from "./+types/hosts";

export function meta({}: Route.MetaArgs) {
  return [{ title: "Manage hosts · Liminal Calendar" }];
}

/** The Liminal Calendar Manager and Limicon admins only (LIM-12, LIM-13). */
async function requireManager(context: Route.LoaderArgs["context"], request: Request) {
  const services = context.get(servicesContext);
  const access = await requireLiminalAccount(services, request);
  if (!access.canManage) throw data("Only the Liminal Calendar Manager can open this page.", { status: 403 });
  return { services, access };
}

export async function loader({ request, context }: Route.LoaderArgs) {
  const { services, access } = await requireManager(context, request);
  const query = new URL(request.url).searchParams;
  const q = query.get("q")?.trim().slice(0, 100) ?? "";
  const db = services.db();
  const [roles, found] = await Promise.all([listLiminalRoles(db), q ? findLiminalPeople(db, q, 20) : Promise.resolve([])]);
  return { roles, found, q, access, changed: query.get("changed") };
}

export async function action({ request, context }: Route.ActionArgs) {
  const { services, access } = await requireManager(context, request);
  const form = await request.formData();
  const profileId = String(form.get("profileId") ?? "");
  const raw = String(form.get("role") ?? "");
  const next: LiminalRole = raw === "host" || raw === "manager" ? raw : null;
  const current = await getLiminalRole(services.db(), profileId);
  if (current === undefined) throw data("No such account", { status: 404 });
  if (!canSetRole(access, current, next)) throw data("You can't make that change.", { status: 403 });
  await setLiminalRole(services.db(), profileId, next);
  const back = new URLSearchParams({ changed: String(form.get("name") ?? "Someone") });
  const q = new URL(request.url).searchParams.get("q");
  if (q) back.set("q", q);
  throw redirect(`/liminal/hosts?${back}`);
}

const ROLE_NAMES = { host: "Host", manager: "Liminal Calendar Manager" } as const;

/**
 * Moves people between member and host on Liminal Calendar. Its roles give nothing on Limicon.
 * Limicon admins can also make someone a manager.
 */
export default function ManageHosts({ loaderData }: Route.ComponentProps) {
  const { roles, found, q, access, changed } = loaderData;
  return (
    <main className="mx-auto max-w-3xl px-4 py-8">
      <h1 className="text-3xl font-semibold">Manage hosts</h1>
      <p className="mt-2">
        Every account is a member, who can RSVP. Hosts can also add events. Anyone who hosts a session at Limicon becomes a host here
        automatically. These roles have no effect on Limicon.
      </p>
      {changed && (
        <p role="status" className="mt-4 rounded border border-[#9CCFBF] bg-[#E6F5EF] p-3 text-[#0F4A3C]">
          Saved: {changed}'s role changed.
        </p>
      )}

      <section aria-labelledby="find" className="mt-8">
        <h2 id="find" className="text-xl font-semibold">
          Find someone
        </h2>
        <Form method="get" role="search" className="mt-2 flex flex-wrap gap-3">
          <label htmlFor="q" className="sr-only">
            Name or email
          </label>
          <input
            id="q"
            name="q"
            type="search"
            defaultValue={q}
            placeholder="Name, or their whole email address"
            className="w-full max-w-sm rounded border border-[#CBB9DD] bg-white px-3 py-2 dark:border-[#4A3A58] dark:bg-[#211829]"
          />
          <button type="submit" className="rounded border border-[#3E2A57] px-4 py-2 font-semibold dark:border-[#CBB9DD]">
            Search
          </button>
        </Form>
        {q && (found.length === 0 ? <p className="mt-3">No accounts match. They need to sign in to Liminal Calendar or Limicon once first.</p> : <PeopleList people={found} access={access} />)}
      </section>

      <section aria-labelledby="current" className="mt-10">
        <h2 id="current" className="text-xl font-semibold">
          Hosts and managers
        </h2>
        {roles.length === 0 ? <p className="mt-2">No hosts yet.</p> : <PeopleList people={roles} access={access} />}
      </section>
    </main>
  );
}

function PeopleList({ people, access }: { people: (LiminalPerson & { email?: string })[]; access: LiminalAccess }) {
  const busy = useNavigation().state !== "idle";
  const button = "rounded border border-[#3E2A57] px-3 py-1 text-sm font-semibold disabled:opacity-60 dark:border-[#CBB9DD]";
  const choices: { role: LiminalRole; label: string }[] = [
    { role: "host", label: "Make host" },
    { role: null, label: "Make member" },
    { role: "manager", label: "Make manager" },
  ];
  return (
    <ul className="mt-3 grid gap-2">
      {people.map((person) => (
        <li key={person.id} className="flex flex-wrap items-center gap-3 rounded-lg border border-[#E1D5EC] bg-white p-3 dark:border-[#3A2D47] dark:bg-[#211829]">
          <div className="mr-auto">
            <p className="font-semibold">{person.name}</p>
            <p className="text-sm opacity-80">
              {person.role ? ROLE_NAMES[person.role] : "Member"}
              {(person.email || person.hint) && ` · ${person.email || person.hint}`}
            </p>
          </div>
          {choices
            .filter((choice) => canSetRole(access, person.role, choice.role))
            .map((choice) => (
              <Form method="post" key={String(choice.role)}>
                <input type="hidden" name="profileId" value={person.id} />
                <input type="hidden" name="name" value={person.name} />
                <input type="hidden" name="role" value={choice.role ?? ""} />
                <button type="submit" disabled={busy} className={button}>
                  {choice.label}
                </button>
              </Form>
            ))}
        </li>
      ))}
    </ul>
  );
}
