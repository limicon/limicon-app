import { Link, NavLink, Outlet } from "react-router";

import { emailTabClass } from "~/components/email-tabs";
import { editionFor } from "~/lib/current-edition.server";
import { requirePrivilege } from "~/middleware/services.server";
import type { Route } from "./+types/limicon-layout";

/** Editing an event needs the `settings` privilege (app/lib/admin-roles.ts). */
export const middleware: Route.MiddlewareFunction[] = [requirePrivilege("settings")];

export async function loader({ context, params }: Route.LoaderArgs) {
  const { edition, path } = await editionFor(context, params.year);
  return { name: edition.name, live: edition.live, path };
}

const TABS = [
  { tab: "event", label: "Event Info" },
  { tab: "tickets", label: "Tickets" },
  { tab: "discounts", label: "Discounts" },
  { tab: "settings", label: "Settings" },
  { tab: "links", label: "Member Links" },
  { tab: "stitchfest", label: "Stitchfest" },
];

/** Editing an event: its name and the tabs, in the Emails tabs' style. */
export default function LimiconLayout({ loaderData }: Route.ComponentProps) {
  const { name, live, path } = loaderData;
  return (
    <>
      <p className="mb-2">
        <Link to="/admin/limicon" className="underline">← Limicon Events</Link>
      </p>
      <div className="mb-6 flex flex-wrap items-center justify-between gap-4">
        <h1 className="min-w-0 text-3xl font-semibold break-words">Edit {name}</h1>
        <nav aria-label="Edit event" className="grid w-full grid-cols-2 gap-1 rounded-lg border border-brand-c9dadc bg-white p-1 sm:flex sm:w-auto sm:flex-wrap dark:border-brand-24363b dark:bg-brand-12201f">
          {TABS.map(({ tab, label }) => (
            <NavLink key={tab} to={`${path}/${tab}`} className={({ isActive }) => emailTabClass(isActive)}>{label}</NavLink>
          ))}
        </nav>
      </div>
      {!live && (
        <p className="mb-6 max-w-[68ch]">
          This event isn't live yet: the website, registration and the Members area still use the current one. Make it live under{" "}
          <Link to={`${path}/settings`} className="underline">Settings</Link> when you're ready to switch.
        </p>
      )}
      <Outlet />
    </>
  );
}
