import { NavLink } from "react-router";

import type { Privilege } from "~/lib/admin-roles";

/** The Emails page's tabs, and the privileges that open each, any one of them. */
export const EMAIL_TABS: { to: string; label: string; needs: Privilege[] }[] = [
  { to: "/admin/inbox", label: "Inbox", needs: ["admin", "inbox"] },
  { to: "/admin/campaigns", label: "Campaigns", needs: ["admin", "email"] },
  { to: "/admin/automations", label: "Automations", needs: ["admin", "email"] },
];

/** The first tab `privileges` opens, where the menu's Emails goes. */
export function firstEmailTab(privileges: readonly string[]): string | null {
  return EMAIL_TABS.find((tab) => tab.needs.some((p) => privileges.includes(p)))?.to ?? null;
}

/** One tab in the console's tab style, for the Emails tabs and the Automations page's own. */
export const emailTabClass = (active: boolean) =>
  `flex items-center justify-center rounded-lg px-1 py-2 text-center text-[0.8125rem] font-semibold min-[360px]:text-sm sm:px-4 sm:text-base ${active ? "bg-brand-15383f text-warm-f3e6d7 dark:bg-warm-f3e6d7 dark:text-brand-15383f" : "hover:bg-black/5 dark:hover:bg-white/10"}`;

/**
 * The Emails page's heading and its tabs, Inbox, Campaigns and Automations, in the Schedule's tab
 * style. Tabs the viewer's role doesn't open are left out.
 */
export function EmailTabs({ privileges, headingLevel = 1 }: { privileges: readonly string[]; headingLevel?: 1 | null }) {
  // The Inbox's folders have their own heading, so there "Emails" is just a label.
  const Heading = headingLevel === 1 ? "h1" : "p";
  const tabs = EMAIL_TABS.filter((tab) => tab.needs.some((p) => privileges.includes(p)));
  return (
    <div className="mb-6 flex flex-wrap items-center justify-between gap-4">
      <Heading className="text-3xl font-semibold">Emails</Heading>
      {tabs.length > 1 && (
        <nav
          aria-label="Emails"
          style={{ gridTemplateColumns: `repeat(${tabs.length}, minmax(0, 1fr))` }}
          className="grid w-full gap-1 rounded-lg border border-brand-c9dadc bg-white p-1 sm:inline-grid sm:w-auto dark:border-brand-24363b dark:bg-brand-12201f"
        >
          {tabs.map(({ to, label }) => (
            <NavLink key={to} to={to} className={({ isActive }) => emailTabClass(isActive)}>
              {label}
            </NavLink>
          ))}
        </nav>
      )}
    </div>
  );
}
