import { Link, NavLink, Outlet } from "react-router";

import { secondaryButton } from "~/components/admin-ui";
import { emailTabClass } from "~/components/email-tabs";
import type { Privilege } from "~/lib/admin-roles";
import { editionFor } from "~/lib/current-edition.server";
import { requirePrivilege } from "~/middleware/services.server";
import type { Route } from "./+types/limicon-view";

/** Each tab checks its own privilege too. */
export const middleware: Route.MiddlewareFunction[] = [requirePrivilege("settings", "orders")];

/** The tabs and the privileges that open each, any one of them, as on the console's own pages for the same things. */
const TABS: { tab: string; label: string; needs: Privilege[] }[] = [
  { tab: "overview", label: "Overview", needs: ["settings", "orders"] },
  { tab: "guests", label: "Guests", needs: ["admin", "orders"] },
  { tab: "sessions", label: "Sessions", needs: ["admin"] },
  { tab: "revenue", label: "Revenue", needs: ["orders"] },
];

export async function loader({ context, params }: Route.LoaderArgs) {
  const { services, edition } = await editionFor(context, params.year);
  const privileges = await services.privileges();
  return {
    name: edition.name,
    year: edition.year,
    canEdit: privileges.has("settings") && !edition.ended,
    tabs: TABS.filter((t) => t.needs.some((p) => privileges.has(p))).map(({ tab, label }) => ({ tab, label })),
  };
}

/** Viewing an event: its name and the tabs its viewer's role opens. */
export default function LimiconView({ loaderData }: Route.ComponentProps) {
  const { name, year, canEdit, tabs } = loaderData;
  return (
    <>
      <p className="mb-2">
        <Link to="/admin/limicon" className="underline">← Limicon Events</Link>
      </p>
      <div className="mb-6 flex flex-wrap items-center justify-between gap-4">
        <div className="flex min-w-0 flex-wrap items-center gap-3">
          <h1 className="min-w-0 text-3xl font-semibold break-words">{name}</h1>
          {canEdit && <Link to={`/admin/limicon/${year}/event`} className={secondaryButton}>Edit</Link>}
        </div>
        <nav aria-label="Event" className="grid w-full grid-cols-2 gap-1 rounded-lg border border-brand-c9dadc bg-white p-1 sm:inline-flex sm:w-auto dark:border-brand-24363b dark:bg-brand-12201f">
          {tabs.map(({ tab, label }) => (
            <NavLink key={tab} to={`/admin/limicon/${year}/${tab}`} className={({ isActive }) => emailTabClass(isActive)}>{label}</NavLink>
          ))}
        </nav>
      </div>
      <Outlet />
    </>
  );
}
