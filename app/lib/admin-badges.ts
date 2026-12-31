/**
 * Badges: the red numbers beside the console's menu items, each of which a person can turn on or off
 * in their own Settings (docs/feature-admin-console.md → Settings). The counting is in
 * admin-badges.server.ts.
 */
import type { Privilege } from "./admin-roles";

/** The pages whose badges count what came since someone last opened them. */
export const BADGE_PAGES = {
  host: "/admin/forms/submissions/host",
  harvest: "/admin/forms/submissions/harvest",
  content: "/admin/forms/submissions/content",
  sessions: "/admin/sessions",
  users: "/admin/users",
} as const;
export type BadgePage = keyof typeof BADGE_PAGES;

export type AdminBadge = {
  key: string;
  label: string;
  /** What the number counts. */
  help: string;
  /** The menu item it's beside. Badges that share one add up. */
  item: string;
  /** The privileges that open what it counts, any one of them; empty for everyone with a role. */
  needs: readonly Privilege[];
  /** Whether it's on for someone who hasn't chosen. */
  on: boolean;
  /** Always on, so nobody misses what it counts: Settings lists it but doesn't let anyone turn it off. */
  always?: true;
  /** Set when it counts what's new rather than what's waiting. */
  pages?: readonly BadgePage[];
};

/** Urgent tasks, at the top of the Tasks page. */
export const URGENT_PATH = "/admin/tasks#urgent";

export const ADMIN_BADGES = [
  { key: "urgent", label: "Urgent", help: "Incident reports, reported posts and co-creation requests still to deal with.", item: URGENT_PATH, needs: ["admin"], on: true, always: true },
  { key: "tasks", label: "Tasks", help: "Open tasks you're responsible for.", item: "/admin/tasks", needs: [], on: true },
  { key: "discussions", label: "Discussions", help: "Posts and comments you haven't seen.", item: "/admin/discussions", needs: ["organizing"], on: true },
  { key: "emails", label: "Emails", help: "Unread emails in your inbox.", item: "/admin/emails", needs: ["admin", "inbox"], on: true },
  { key: "insights", label: "Insights", help: "Things under Needs attention.", item: "/admin/insights", needs: ["insights"], on: true },
  { key: "incidents", label: "Incident reports", help: "Reports nobody has addressed yet. Beside Forms.", item: "/admin/forms", needs: ["admin"], on: true },
  { key: "co_creation", label: "Co-Creation Requests", help: "Requests not yet talked about at a meeting. Beside Forms.", item: "/admin/forms", needs: ["admin"], on: true },
  { key: "stitchfest", label: "Stitchfest applications", help: "Applications to approve before they show on the Stitchfest page. Beside Forms.", item: "/admin/forms", needs: ["settings"], on: true },
  { key: "reports", label: "Reported posts", help: "Reports nobody has addressed yet. Beside Forms.", item: "/admin/forms", needs: ["admin"], on: true },
  { key: "feedback", label: "Feedback forms", help: "New Session Host Feedback and Session Participant Feedback. Beside Forms.", item: "/admin/forms", needs: ["admin"], on: false, pages: ["host", "harvest"] },
  { key: "content", label: "Content submissions", help: "New session content. Beside Forms.", item: "/admin/forms", needs: ["admin"], on: false, pages: ["content"] },
  { key: "sessions", label: "Sessions", help: "Sessions newly put on the calendar. A repeating session counts once.", item: "/admin/sessions", needs: ["admin"], on: false, pages: ["sessions"] },
  { key: "users", label: "Users", help: "New accounts.", item: "/admin/users", needs: ["admin", "orders"], on: false, pages: ["users"] },
] as const satisfies readonly AdminBadge[];

export type BadgeKey = (typeof ADMIN_BADGES)[number]["key"];

/** The badges someone with these privileges can have. */
export function badgesFor(privileges: ReadonlySet<string>): (AdminBadge & { key: BadgeKey })[] {
  return ADMIN_BADGES.filter((badge) => badge.needs.length === 0 || badge.needs.some((p) => privileges.has(p)));
}

/** The ones that show, given what they've chosen: those always on, then their choice where they made one, else the default. */
export function shownBadges(privileges: ReadonlySet<string>, choices: ReadonlyMap<string, boolean>): Set<BadgeKey> {
  return new Set(badgesFor(privileges).filter((badge) => badge.always || (choices.get(badge.key) ?? badge.on)).map((badge) => badge.key));
}

/** The page at this address whose badge starts again from nothing when it's opened, if it's one. */
export function badgePageAt(pathname: string): BadgePage | null {
  const path = pathname.replace(/\/+$/, "");
  return (Object.keys(BADGE_PAGES) as BadgePage[]).find((page) => BADGE_PAGES[page] === path) ?? null;
}

/** Each badge's number, and the two that add up to Feedback forms', for the forms' own numbers. */
export type BadgeCounts = Partial<Record<BadgeKey | "host" | "harvest", number>>;

/** Each menu item's number, adding up the badges beside it. */
export function countsByItem(counts: BadgeCounts): Record<string, number> {
  const totals: Record<string, number> = {};
  for (const badge of ADMIN_BADGES) totals[badge.item] = (totals[badge.item] ?? 0) + (counts[badge.key] ?? 0);
  return totals;
}

/** What a screen reader says after a menu item's number. */
export function badgeWords(item: string): string {
  switch (item) {
    case "/admin/emails": return "unread";
    case "/admin/tasks": return "open";
    case "/admin/discussions":
    case "/admin/sessions":
    case "/admin/users": return "new";
    case URGENT_PATH: return "to deal with";
    default: return "to look at";
  }
}
