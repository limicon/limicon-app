import { NavLink, Outlet } from "react-router";

import { requirePrivilege } from "~/middleware/services.server";
import type { Route } from "./+types/limicon-layout";

/** Everything under Limicon needs the `settings` privilege (app/lib/admin-roles.ts). */
export const middleware: Route.MiddlewareFunction[] = [requirePrivilege("settings")];

/** Runs the middleware for every tab below, data requests included. */
export function loader() {
  return null;
}

const TABS = [
  { to: "/admin/limicon/event", label: "Event Info" },
  { to: "/admin/limicon/tickets", label: "Tickets" },
  { to: "/admin/limicon/discounts", label: "Discounts" },
  { to: "/admin/limicon/settings", label: "Settings" },
  { to: "/admin/limicon/links", label: "Member Links" },
];

/** The Limicon page's heading and tabs, in the Emails tabs' style. */
export default function LimiconLayout() {
  return (
    <>
      <div className="mb-6 flex flex-wrap items-center justify-between gap-4">
        <h1 className="text-3xl font-semibold">Limicon</h1>
        <nav aria-label="Limicon" className="grid w-full grid-cols-2 gap-1 rounded-lg border border-brand-c9dadc bg-white p-1 sm:inline-grid sm:w-auto sm:grid-cols-[repeat(5,auto)] dark:border-brand-24363b dark:bg-brand-12201f">
          {TABS.map(({ to, label }) => (
            <NavLink
              key={to}
              to={to}
              className={({ isActive }) =>
                `flex items-center justify-center rounded-lg px-2 py-2 text-center text-sm font-semibold sm:px-3 sm:text-base ${isActive ? "bg-brand-15383f text-warm-f3e6d7 dark:bg-warm-f3e6d7 dark:text-brand-15383f" : "hover:bg-black/5 dark:hover:bg-white/10"}`
              }
            >
              {label}
            </NavLink>
          ))}
        </nav>
      </div>
      <Outlet />
    </>
  );
}
