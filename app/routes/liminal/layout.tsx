import { Form, Link, NavLink, Outlet } from "react-router";

import { servicesContext } from "~/context";
import { limiconInSession } from "~/lib/liminal";
import { getLiminalAccess } from "~/lib/liminal.server";
import type { Route } from "./+types/layout";

export async function loader({ context }: Route.LoaderArgs) {
  const services = context.get(servicesContext);
  const [access, { edition }] = await Promise.all([getLiminalAccess(services), services.membership()]);
  // During Limicon, Liminal Calendar points visitors to registration (LIM-20). Today in UTC, as on
  // Limicon's front page.
  const inSession = limiconInSession(edition, new Date().toISOString().slice(0, 10));
  return {
    signedIn: access.signedIn,
    canHost: access.canHost,
    canManage: access.canManage,
    limicon: inSession && edition ? { year: edition.year, registerUrl: `${services.settings.appUrl}/tickets` } : null,
  };
}

/**
 * Liminal Calendar's shell: its own name, menu and colors, apart from Limicon's site and Members
 * area, though it runs on the same accounts.
 */
export default function LiminalLayout({ loaderData }: Route.ComponentProps) {
  const { signedIn, canHost, canManage, limicon } = loaderData;
  const link = ({ isActive }: { isActive: boolean }) =>
    `rounded-lg px-2 py-1 hover:underline ${isActive ? "font-semibold underline underline-offset-4" : ""}`;
  return (
    <div className="lm-root min-h-screen bg-[#FAF7FC] text-[#2B1F3A] dark:bg-[#17111D] dark:text-[#EDE4F5]">
      <header className="bg-[#3E2A57] text-[#F6EFFC]">
        <nav aria-label="Liminal Calendar" className="mx-auto flex max-w-5xl flex-wrap items-center gap-x-5 gap-y-2 px-4 py-4">
          <Link to="/liminal" className="mr-auto text-xl font-semibold">
            Liminal Calendar
          </Link>
          <NavLink to="/liminal" end className={link}>
            Calendar
          </NavLink>
          <NavLink to="/liminal/about" className={link}>
            About
          </NavLink>
          {canHost && (
            <NavLink to="/liminal/host" className={link}>
              My events
            </NavLink>
          )}
          {canManage && (
            <NavLink to="/liminal/members" className="rounded-lg bg-[#F6EFFC] px-3 py-1 font-semibold text-[#3E2A57] hover:bg-white">
              View members
            </NavLink>
          )}
          {signedIn ? (
            <Form method="post" action="/sign-out">
              <button type="submit" className="rounded-lg px-2 py-1 hover:underline">
                Sign out
              </button>
            </Form>
          ) : (
            <NavLink to="/liminal/sign-in" className={link}>
              Sign in
            </NavLink>
          )}
        </nav>
      </header>
      {limicon && (
        <section aria-labelledby="limicon-note" className="border-b border-brand-c9dadc bg-brand-e8f1f2 px-4 py-5 text-brand-15383f dark:border-brand-24363b dark:bg-brand-12201f dark:text-brand-e3eef0">
          <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-4">
            <div className="max-w-2xl">
              <h2 id="limicon-note" className="text-lg font-semibold">Limicon {limicon.year} is happening now</h2>
              <p className="mt-1">
                Limicon is a month of open-space sessions. Some of them are on this calendar too, and you'll need a Limicon ticket to join those dates.
              </p>
            </div>
            <a href={limicon.registerUrl} className="rounded-lg bg-brand-15383f px-5 py-2.5 font-semibold text-warm-f3e6d7 hover:bg-brand-0f2a30 dark:bg-warm-f3e6d7 dark:text-brand-15383f">
              Register for Limicon
            </a>
          </div>
        </section>
      )}
      <div id="content">
        <Outlet />
      </div>
    </div>
  );
}
