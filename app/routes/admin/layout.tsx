import { useEffect, useState, type CSSProperties, type ReactNode } from "react";
import { Form, Link, Outlet, useFetcher, useLocation, useMatches } from "react-router";

import "~/components/admin-sky.css";
import { servicesContext } from "~/context";
import { DropMenu } from "~/components/drop-menu";
import { firstEmailTab } from "~/components/email-tabs";
import { usePopover } from "~/components/use-popover";
import { useKeepPhoneNotifications } from "~/components/phone-notifications";
import { badgePageAt, badgeWords, countsByItem, URGENT_PATH } from "~/lib/admin-badges";
import { countBadges, getShownBadges } from "~/lib/admin-badges.server";
import { formEntries } from "~/lib/form-entries";
import { adminColorVars } from "~/lib/admin-theme";
import type { Privilege } from "~/lib/admin-roles";
import { listCustomForms } from "~/lib/custom-forms.server";
import { requireAdmin } from "~/middleware/services.server";
import type { loader as insightsBadge } from "./insights-badge";
import type { Route } from "./+types/layout";

export const middleware: Route.MiddlewareFunction[] = [requireAdmin];

export async function loader({ context, url }: Route.LoaderArgs) {
  const services = context.get(servicesContext);
  const [{ edition }, privileges] = await Promise.all([services.membership(), services.privileges()]);
  const db = services.db();
  const viewer = { id: services.viewer!.userId, privileges };
  const shown = await getShownBadges(db, viewer);
  const [counts, custom] = await Promise.all([
    countBadges(db, viewer, shown, edition?.id ?? null, badgePageAt(url.pathname)),
    privileges.has("settings") ? listCustomForms(db) : null,
  ]);
  // Forms' items under its arrow, each with its part of Forms' number.
  const forms = custom && formEntries(privileges, custom).filter((form) => form.opens).map(({ key, title, to, badge }) => ({
    key, title, to, count: badge ? (counts[badge.count] ?? 0) : 0, words: badge?.words ?? "",
  }));
  // Each menu item's badge.
  const toAddress = countsByItem(counts);
  return { toAddress, forms: forms ?? [], insightsBadge: shown.has("insights"), emailsTo: firstEmailTab([...privileges]), editionYear: edition?.year ?? null, email: services.viewer?.email ?? null, privileges: [...privileges] };
}

/** `under` lists other addresses whose pages show the item as the current one. */
type MenuItem = { to: string; label: string; needs?: Privilege[]; under?: string[] };

/**
 * The console's pages in groups, a short line between them: Urgent, Calendar, Tasks, Discussions, Emails and Insights, then people, then what
 * the event and site are made of, then Limicon's own settings, the past, and the viewer's own Settings. Each page lists the
 * privileges that open it, any one of them (none for Tasks and Settings). The Overview opens from the Limicon name above them.
 */
const groups: MenuItem[][] = [
  [
    // The box at the top of Tasks.
    { to: URGENT_PATH, label: "Urgent", needs: ["admin"] },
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
    { to: "/admin/forms", label: "Forms", needs: ["settings"], under: ["/admin/co-creation", "/admin/incidents", "/admin/reports"] },
  ],
  [
    { to: "/admin/limicon", label: "Limicon Events", needs: ["settings", "orders"] },
    { to: "/admin/archive", label: "Archive", needs: ["admin"] },
    { to: "/admin/settings", label: "Settings" },
  ],
];

/**
 * How many things Insights says need attention, or 0 while the badge is off or still being counted.
 * Counting takes too long to hold up each page, so it's asked for when the console opens, and again
 * when the viewer goes to or from Insights.
 */
function useInsightsBadge(on: boolean, pathname: string): number {
  const { load, data } = useFetcher<typeof insightsBadge>();
  const onInsights = pathname.startsWith("/admin/insights");
  useEffect(() => {
    if (on) void load("/admin/insights-badge");
  }, [on, onInsights, load]);
  return on ? (data?.count ?? 0) : 0;
}

/** The admin console's shell (ADM-1): its own menu, apart from the public site and Members area. */
export default function AdminLayout({ loaderData }: Route.ComponentProps) {
  useKeepPhoneNotifications();
  const name = loaderData.editionYear ? `Limicon ${loaderData.editionYear}` : "Limicon";
  // Every page shares one content width so right edges line up; a page that previews the public
  // site edge to edge opts out with `handle = { fullWidth: true }`.
  const { pathname, hash } = useLocation();
  // The server never sees the hash, so the first render leaves it out, to match the server's.
  const [place, setPlace] = useState("");
  useEffect(() => setPlace(hash), [hash]);
  const fullWidth = useMatches().some((match) => (match.handle as { fullWidth?: boolean } | undefined)?.fullWidth);
  const insights = useInsightsBadge(loaderData.insightsBadge, pathname);
  const badges: Record<string, number> = { ...loaderData.toAddress, "/admin/insights": insights };
  const at = (path: string) => pathname === path || pathname.startsWith(`${path}/`);
  const isCurrent = (item: MenuItem) => {
    const urgent = `${pathname}${place}` === URGENT_PATH;
    if (item.to === URGENT_PATH) return urgent;
    return [item.to, ...(item.under ?? [])].some(at) && !(urgent && item.to === "/admin/tasks");
  };
  // Beside the page, the items spread out or close up to fit the window (.adm-side-fit), so the menu shows whole, sign-out included.
  const menu = (
    <nav aria-label="Admin" className="w-full">
      <ul className="adm-menu flex flex-col">
        {groups
          .map((group) => group.filter((item) => !item.needs || item.needs.some((p) => loaderData.privileges.includes(p))))
          .filter((group) => group.length > 0)
          .flatMap((group, g) => group.map((section, i) => (
          <MenuRow key={section.to} first={g > 0 && i === 0} forms={section.to === "/admin/forms" ? loaderData.forms : []} at={at}>
            <Link
              to={section.to === "/admin/emails" ? (loaderData.emailsTo ?? section.to) : section.to}
              aria-current={isCurrent(section) ? "page" : undefined}
              className={`block min-w-0 flex-1 rounded-lg px-2 py-1.5 adm-menu-item font-medium md:px-3 md:leading-snug ${isCurrent(section) ? "adm-current" : "hover:bg-white/15"}`}
            >
              {section.label}
              <MenuBadge count={badges[section.to] ?? 0} words={badgeWords(section.to)} />
            </Link>
          </MenuRow>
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
  const waiting = Object.values(badges).some((count) => count > 0);
  return (
    <div
      style={adminColorVars() as CSSProperties}
      className="adm-sky min-h-screen text-brand-15383f md:grid md:grid-cols-[16rem_1fr] dark:text-brand-e3eef0"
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
      <aside className="adm-side adm-side-fit hidden text-white md:sticky md:top-0 md:block md:h-screen [@media(max-height:37.49rem)]:overflow-y-auto">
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

type FormLink = { key: string; title: string; to: string; count: number; words: string };

/**
 * One item of the menu, `first` in its group or not. With `forms`, an arrow beside it lists them:
 * beside the side menu, or under the item on phones and very short windows.
 */
function MenuRow({ first, forms, at, children }: { first: boolean; forms: FormLink[]; at: (path: string) => boolean; children: ReactNode }) {
  const { open, setOpen, box, button } = usePopover<HTMLLIElement>("click");
  return (
    <li ref={box} className={`${first ? "adm-menu-break" : ""} ${forms.length > 0 ? "adm-forms" : ""}`}>
      <div className="adm-menu-row flex items-stretch gap-1">
        {children}
        {forms.length > 0 && (
          <button
            ref={button}
            type="button"
            aria-expanded={open}
            aria-label="Show each form"
            onClick={() => setOpen(!open)}
            className="w-9 shrink-0 rounded-lg hover:bg-white/15"
          >
            <span aria-hidden="true" className={`adm-forms-arrow inline-block transition-[rotate] motion-reduce:transition-none ${open ? "rotate-180" : ""}`}>▾</span>
          </button>
        )}
      </div>
      {open && (
        <ul aria-label="Each form" className="adm-forms-list my-1 ml-3 border-l border-white/30 pl-1">
          {forms.map((form) => (
            <li key={form.key}>
              <Link
                to={form.to}
                aria-current={at(form.to) ? "page" : undefined}
                className={`block rounded-lg px-2 py-1 text-sm leading-snug ${at(form.to) ? "adm-current" : "hover:bg-white/15"}`}
              >
                {form.title}
                <MenuBadge count={form.count} words={form.words} />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </li>
  );
}

/** A menu item's red number, a bare one so the item stays on one line, with what it counts for screen readers. */
function MenuBadge({ count, words }: { count: number; words: string }) {
  if (count === 0) return null;
  return (
    <span className="-mr-2 ml-1.5 inline-block rounded-full bg-[#B3261E] px-2 py-0.5 text-xs font-bold whitespace-nowrap text-white">
      {count}
      <span className="sr-only"> {words}</span>
    </span>
  );
}
