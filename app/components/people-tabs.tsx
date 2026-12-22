import { Link, NavLink } from "react-router";

import { secondaryButton } from "~/components/admin-ui";

const tabs = [
  { to: "/members/people", label: "Members", end: true },
  { to: "/members/people/map", label: "Network map", end: false },
  { to: "/members/people/matches", label: "My matches", end: false },
] as const;

/**
 * The top of the Members page's three tabs (docs/feature-network-map.md): its heading, the
 * member's own profile link and the tab bar, which looks like the Schedule's. Each tab is a page of its own, so links to one tab
 * open it directly.
 */
export function PeopleHeader({ userId, intro }: { userId: string; intro: string }) {
  return (
    <>
      <Link to="/members/community" className="text-sm underline">← Back to Community Discussions</Link>
      <header className="mt-3 flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-3xl font-semibold">Members</h1>
          <p className="mt-2 max-w-[68ch]">{intro}</p>
        </div>
        <Link to={`/members/people/${userId}`} className={secondaryButton}>Your profile</Link>
      </header>
      <nav aria-label="Members tabs" className="mt-6 mb-6 grid w-full grid-cols-3 gap-1 rounded-lg border border-brand-c9dadc bg-white p-1 sm:inline-grid sm:w-auto dark:border-brand-24363b dark:bg-brand-12201f">
        {tabs.map((tab) => (
          <NavLink
            key={tab.to}
            to={tab.to}
            end={tab.end}
            className={({ isActive }) =>
              `flex items-center justify-center rounded-lg px-2 py-2 text-center text-sm font-semibold sm:px-4 sm:text-base ${
                isActive ? "bg-brand-15383f text-warm-f3e6d7 dark:bg-warm-f3e6d7 dark:text-brand-15383f" : "hover:bg-black/5 dark:hover:bg-white/10"
              }`
            }
          >
            {tab.label}
          </NavLink>
        ))}
      </nav>
    </>
  );
}
