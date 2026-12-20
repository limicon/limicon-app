import { Link, NavLink, Outlet, useLocation } from "react-router";

import { EmailTabs } from "~/components/email-tabs";
import { servicesContext } from "~/context";
import { parseFolder, type InboxFolder } from "~/lib/inbox";
import { countDrafts, countUnread } from "~/lib/inbox.server";
import { requirePrivilege } from "~/middleware/services.server";
import type { Route } from "./+types/inbox-layout";

/** Admins, and roles that view and reply to team@ email (app/lib/admin-roles.ts). */
export const middleware: Route.MiddlewareFunction[] = [requirePrivilege("admin", "inbox")];

/** Wide like a mail app, not the console's usual column. */
export const handle = { fullWidth: true };

export async function loader({ context }: Route.LoaderArgs) {
  const services = context.get(servicesContext);
  const db = services.db();
  const viewer = services.viewer!.userId;
  const [unread, drafts, privileges] = await Promise.all([countUnread(db, viewer), countDrafts(db, viewer), services.privileges()]);
  return { unread, drafts, replies: services.settings.postmarkInboundAddress !== null, privileges: [...privileges] };
}

const folders: { folder: InboxFolder; label: string }[] = [
  { folder: "inbox", label: "Inbox" },
  { folder: "starred", label: "Starred" },
  { folder: "drafts", label: "Drafts" },
  { folder: "sent", label: "Sent" },
  { folder: "deleted", label: "Deleted" },
];

/**
 * Emails → Inbox, the team inbox (docs/feature-admin-console.md → The team inbox): team@limicon.org's mail, laid
 * out like Gmail, with Compose and the folders down the left.
 */
export default function InboxLayout({ loaderData }: Route.ComponentProps) {
  const location = useLocation();
  const onList = location.pathname === "/admin/inbox";
  const current = onList ? parseFolder(new URLSearchParams(location.search).get("folder")) : null;
  return (
    <>
    <EmailTabs privileges={loaderData.privileges} headingLevel={null} />
    <div className="grid gap-6 lg:grid-cols-[11rem_1fr]">
      <nav aria-label="Mail folders" className="flex flex-wrap items-center gap-2 lg:flex-col lg:items-stretch">
        <Link to="/admin/inbox/compose" className="mb-2 inline-flex items-center gap-2 rounded-lg bg-[#C2E7FF] px-5 py-3 font-semibold text-[#001D35] shadow-sm hover:shadow-md lg:mb-3">
          <span aria-hidden="true">✎</span> Compose
        </Link>
        {folders.map(({ folder, label }) => {
          const count = folder === "inbox" ? loaderData.unread : folder === "drafts" ? loaderData.drafts : 0;
          const active = current === folder;
          return (
            <Link
              key={folder}
              to={folder === "inbox" ? "/admin/inbox" : `/admin/inbox?folder=${folder}`}
              aria-current={active ? "page" : undefined}
              className={`flex items-center justify-between gap-3 rounded-lg px-4 py-1.5 ${active ? "bg-[#D3E3FD] font-bold text-[#001D35]" : "hover:bg-black/5 dark:hover:bg-white/10"}`}
            >
              <span>{label}</span>
              {count > 0 && (
                <span className={folder === "inbox" ? "font-bold" : "text-sm"}>
                  {count}
                  <span className="sr-only">{folder === "inbox" ? " unread" : " drafts"}</span>
                </span>
              )}
            </Link>
          );
        })}
        <NavLink
          to="/admin/inbox/settings"
          className={({ isActive }) => `rounded-lg px-4 py-1.5 lg:mt-4 ${isActive ? "bg-[#D3E3FD] font-bold text-[#001D35]" : "hover:bg-black/5 dark:hover:bg-white/10"}`}
        >
          Inbox settings
        </NavLink>
        {!loaderData.replies && (
          <p className="mt-4 hidden text-xs opacity-75 lg:block">
            Replies to emails sent from here go to team@ in Gmail until Postmark's inbound address is set up.
          </p>
        )}
      </nav>
      <div className="min-w-0">
        <Outlet />
      </div>
    </div>
    </>
  );
}
