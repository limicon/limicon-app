import { Link, NavLink } from "react-router";

import { secondaryButton } from "~/components/admin-ui";

const tabs = [
  { to: "/members/people", label: "Directory", end: true },
  { to: "/members/people/matches", label: "Matches", end: false },
  { to: "/members/people/map", label: "Network map", end: false },
] as const;

/**
 * The top of the Members page's three tabs (docs/feature-network-map.md): its heading, the
 * member's own profile link and the tab bar. Each tab is a page of its own, so links to one tab
 * open it directly.
 */
export function PeopleHeader({ userId, intro }: { userId: string; intro: string }) {
  return (
    <>
      <Link to="/members/community" className="text-sm underline">← Back to Community</Link>
      <header className="mt-3 flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-3xl font-semibold">Members</h1>
          <p className="mt-2 max-w-[68ch]">{intro}</p>
        </div>
        <Link to={`/members/people/${userId}`} className={secondaryButton}>Your profile</Link>
      </header>
      <nav aria-label="Members tabs" className="mt-6 mb-6 border-b border-brand-c9dadc dark:border-brand-24363b">
        <ul className="-mb-px flex flex-wrap gap-x-1">
          {tabs.map((tab) => (
            <li key={tab.to}>
              <NavLink
                to={tab.to}
                end={tab.end}
                className={({ isActive }) =>
                  `block border-b-2 px-4 py-2 font-semibold ${
                    isActive
                      ? "border-brand-15383f dark:border-brand-8cc7d3"
                      : "border-transparent opacity-75 hover:border-brand-9db5b9 hover:opacity-100"
                  }`
                }
              >
                {tab.label}
              </NavLink>
            </li>
          ))}
        </ul>
      </nav>
    </>
  );
}
