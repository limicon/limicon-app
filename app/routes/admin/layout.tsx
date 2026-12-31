import type { CSSProperties } from "react";
import { Form, Link, NavLink, Outlet, useLocation, useMatches } from "react-router";

import "~/components/admin-sky.css";
import { servicesContext } from "~/context";
import { DropMenu } from "~/components/drop-menu";
import { firstEmailTab } from "~/components/email-tabs";
import { useKeepPhoneNotifications } from "~/components/phone-notifications";
import { adminColorVars } from "~/lib/admin-theme";
import type { Privilege } from "~/lib/admin-roles";
import { countNewDiscussions } from "~/lib/discussions.server";
import { countOpenIncidents } from "~/lib/incidents.server";
import { countUnread } from "~/lib/inbox.server";
import { countOpenReports } from "~/lib/reports.server";
import { countStitchApplications } from "~/lib/stitchfest.server";
import { taskAccess } from "~/lib/tasks";
import { countMyOpenTasks } from "~/lib/tasks.server";
import { requireAdmin } from "~/middleware/services.server";
import type { Route } from "./+types/layout";

export const middleware: Route.MiddlewareFunction[] = [requireAdmin];

export async function loader({ context }: Route.LoaderArgs) {
  const services = context.get(servicesContext);
  const [{ edition }, privileges] = await Promise.all([services.membership(), services.privileges()]);
  const db = services.db();
  const viewer = services.viewer!.userId;
  const [openReports, openIncidents, unread, tasks, talk, stitches] = await Promise.all([
    privileges.has("admin") ? countOpenReports(db) : 0,
    privileges.has("admin") ? countOpenIncidents(db, viewer) : 0,
    privileges.has("admin") || privileges.has("inbox") ? countUnread(db, viewer) : 0,
    countMyOpenTasks(db, { id: viewer, ...taskAccess(privileges) }),
    privileges.has("organizing") ? countNewDiscussions(db, viewer) : 0,
    // The only form whose submissions wait for an admin, so the only one Forms counts.
    privileges.has("settings") && edition ? countStitchApplications(db, edition.id).then((count) => count.pending) : 0,
  ]);
  // How many each menu item has to address, shown as a bare number so the item stays on one line.
  const toAddress: Record<string, number> = { "/admin/reports": openReports, "/admin/incidents": openIncidents, "/admin/emails": unread, "/admin/tasks": tasks, "/admin/discussions": talk, "/admin/forms": stitches };
  return { toAddress, emailsTo: firstEmailTab([...privileges]), editionYear: edition?.year ?? null, email: services.viewer?.email ?? null, privileges: [...privileges] };
}

/** `under` lists other addresses whose pages show the item as the current one. */
type MenuItem = { to: string; label: string; needs?: Privilege[]; under?: string[] };

/**
 * The console's pages in groups, a short line between them: Calendar, Tasks, Discussions, Emails and Insights, then people, then what
 * the event and site are made of, then Limicon's own settings, the past, and the viewer's own Settings. Each page lists the
 * privileges that open it, any one of them (none for Tasks and Settings). The Overview opens from the Limicon name above them.
 */
const groups: MenuItem[][] = [
  [
    { to: "/admin/schedule", label: "Calendar", needs: ["organizing"] },
    { to: "/admin/tasks", label: "Tasks" },
    { to: "/admin/discussions", label: "Discussions", needs: ["organizing"] },
    // Emails has three tabs (components/email-tabs.tsx); /admin/emails opens the first the viewer's role opens.
    { to: "/admin/emails", label: "Emails", needs: ["admin", "inbox", "email"], under: ["/admin/inbox", "/admin/campaigns", "/admin/automations"] },
    { to: "/admin/insights", label: "Insights", needs: ["insights"] },
  ],
  [
    { to: "/admin/users", label: "Users", needs: ["admin", "orders"] },
    { to: "/admin/mailing-list", label: "Mailing list", needs: ["admin", "email"] },
    { to: "/admin/team", label: "Team", needs: ["admin"] },
  ],
  [
    { to: "/admin/sessions", label: "Sessions", needs: ["admin"] },
    // The FAQ is one of the website's pages, so it opens from the Website page.
    { to: "/admin/website", label: "Website", needs: ["website"], under: ["/admin/faq"] },
    { to: "/admin/policies", label: "Policies", needs: ["website"] },
    { to: "/admin/forms", label: "Forms", needs: ["settings"] },
    { to: "/admin/co-creation", label: "Co-Creation Suggestions", needs: ["admin"] },
    { to: "/admin/incidents", label: "Incident reports", needs: ["admin"] },
    { to: "/admin/reports", label: "Reported posts", needs: ["admin"] },
  ],
  [
    { to: "/admin/limicon", label: "Limicon Events", needs: ["settings", "orders"] },
    { to: "/admin/archive", label: "Archive", needs: ["admin"] },
    { to: "/admin/settings", label: "Settings" },
  ],
];

/** The admin console's shell (ADM-1): its own menu, apart from the public site and Members area. */
export default function AdminLayout({ loaderData }: Route.ComponentProps) {
  useKeepPhoneNotifications();
  const name = loaderData.editionYear ? `Limicon ${loaderData.editionYear}` : "Limicon";
  // Every page shares one content width so right edges line up; a page that previews the public
  // site edge to edge opts out with `handle = { fullWidth: true }`.
  const { pathname } = useLocation();
  const fullWidth = useMatches().some((match) => (match.handle as { fullWidth?: boolean } | undefined)?.fullWidth);
  // The items spread out as the screen gets taller (.adm-menu-item), so the menu shows whole, sign-out included, without scrolling.
  const menu = (
    <nav aria-label="Admin" className="w-full">
      <ul className="flex flex-col">
        {groups
          .map((group) => group.filter((item) => !item.needs || item.needs.some((p) => loaderData.privileges.includes(p))))
          .filter((group) => group.length > 0)
          .flatMap((group, g) => group.map((section, i) => (
          <li key={section.to} className={g > 0 && i === 0 ? "adm-menu-break" : undefined}>
            <NavLink
              to={section.to === "/admin/emails" ? (loaderData.emailsTo ?? section.to) : section.to}
              className={({ isActive }) =>
                `block rounded-lg px-2 py-1.5 adm-menu-item font-medium md:px-3 md:leading-snug ${
                  isActive || section.under?.some((p) => pathname === p || pathname.startsWith(`${p}/`)) ? "adm-current" : "hover:bg-white/15"
                }`
              }
            >
              {section.label}
              {(loaderData.toAddress[section.to] ?? 0) > 0 && (
                <span className="ml-2 inline-block rounded-full bg-[#B3261E] px-2 py-0.5 text-xs font-bold whitespace-nowrap text-white">
                  {loaderData.toAddress[section.to]}
                  <span className="sr-only"> {section.to === "/admin/emails" ? "unread" : section.to === "/admin/tasks" ? "open" : section.to === "/admin/discussions" ? "new" : section.to === "/admin/forms" ? "to approve" : "to address"}</span>
                </span>
              )}
            </NavLink>
          </li>
        )))}
      </ul>
    </nav>
  );
  const signOut = (
    <Form method="post" action="/sign-out">
      <button type="submit" className="underline">
        Sign out
      </button>
    </Form>
  );
  const waiting = Object.values(loaderData.toAddress).some((count) => count > 0);
  return (
    <div
      style={adminColorVars() as CSSProperties}
      className="adm-sky min-h-screen text-brand-15383f md:grid md:grid-cols-[15rem_1fr] dark:text-brand-e3eef0"
    >
      <div className="adm-sky-lights" aria-hidden="true">
        <i className="a" />
        <i className="b" />
        <i className="c" />
        <i className="d" />
        <b />
      </div>
      {/* Phones: the ways to the public website and the Members area, then ☰ with the side menu's pages. */}
      <header className="mem-phone-bar adm-phone-bar md:hidden">
        <Link to="/admin" title="Admin overview" className="mr-auto min-w-0">
          <span className="block text-xs font-semibold tracking-widest uppercase">Admin</span>
          <span className="mem-wordmark block text-[clamp(0.85rem,4.6vw,1.125rem)] font-semibold whitespace-nowrap">{name}</span>
        </Link>
        <Link to="/" className="mem-knot" aria-label="Limicon public website" title="Limicon public website" />
        <Link to="/members" className="adm-to-members" aria-label="Members area" title="Members area">M</Link>
        <DropMenu
          label={waiting ? "Menu, with items to address" : "Menu"}
          summary={
            <>
              <span className="mem-burger" aria-hidden="true"><i /><i /><i /></span>
              {waiting && <span className="adm-waiting" aria-hidden="true" />}
            </>
          }
          className="mem-phone-menu adm-phone-menu"
          panelClassName="adm-side mem-phone-menu-panel adm-phone-menu-panel"
        >
          {menu}
          <div className="mt-3 border-t border-white/15 px-2 pt-3 text-sm">
            <Link to="/members" className="mb-3 block w-fit rounded-lg border border-white/60 px-3 py-1.5 text-base font-semibold hover:bg-white/10">Go to the Members area</Link>
            {loaderData.email && <span className="block break-all">{loaderData.email}</span>}
            {signOut}
          </div>
        </DropMenu>
      </header>
      <aside className="adm-side hidden text-white md:sticky md:top-0 md:block md:h-screen md:overflow-y-auto">
        <div className="flex flex-col items-stretch gap-y-2 px-5 pt-2 pb-3">
          <Link to="/admin" title="Admin overview" className="px-3">
            <span className="block text-xs font-semibold tracking-widest uppercase">Admin</span>
            <span className="mem-wordmark block text-lg font-semibold whitespace-nowrap">{name}</span>
          </Link>
          {menu}
          <div className="flex w-full flex-wrap items-center gap-x-3 gap-y-1 border-t border-white/15 px-3 pt-2 text-[0.8rem]">
            {loaderData.email && <span className="w-full min-w-0 truncate" title={loaderData.email}>{loaderData.email}</span>}
            <Link to="/members" className="underline">
              Members area
            </Link>
            <Link to="/" className="underline">
              Public website
            </Link>
            {signOut}
          </div>
        </div>
      </aside>
      <main id="content" className="min-w-0 px-3 py-4 md:px-8 md:py-8">
        <div className={`adm-sheet px-4 py-6 md:px-8 md:py-8 ${fullWidth ? "" : "max-w-5xl"}`}>
          <Outlet />
        </div>
      </main>
    </div>
  );
}
