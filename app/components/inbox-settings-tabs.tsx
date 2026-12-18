import { NavLink } from "react-router";

const tabs = [
  { to: "/admin/inbox/settings", label: "General", end: true },
  { to: "/admin/inbox/settings/groups", label: "Groups", end: false },
];

/** The inbox Settings' heading and its tabs: who sees what and signatures, and groups. */
export function InboxSettingsTabs() {
  return (
    <div className="mb-6 flex flex-wrap items-center gap-4">
      <h1 className="text-3xl font-semibold">Inbox settings</h1>
      <nav aria-label="Inbox settings" className="inline-grid grid-cols-2 gap-1 rounded-lg border border-brand-c9dadc bg-white p-1 dark:border-brand-24363b dark:bg-brand-12201f">
        {tabs.map(({ to, label, end }) => (
          <NavLink key={to} to={to} end={end}
            className={({ isActive }) => `rounded-lg px-4 py-1.5 text-center text-sm font-semibold ${isActive ? "bg-brand-15383f text-warm-f3e6d7 dark:bg-warm-f3e6d7 dark:text-brand-15383f" : "hover:bg-black/5 dark:hover:bg-white/10"}`}>
            {label}
          </NavLink>
        ))}
      </nav>
    </div>
  );
}
