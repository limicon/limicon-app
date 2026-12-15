import { Form, Link, NavLink, Outlet, redirect, useLocation, type ShouldRevalidateFunctionArgs } from "react-router";

import { ChatMenu, NotificationBell, useAlertCounts } from "~/components/header-alerts";
import { HostClosed, LIMICON_ENDED } from "~/components/host-closed";
import { ProfileMenu } from "~/components/profile-menu";
import { UnseenCount } from "~/components/unseen-count";
import { servicesContext } from "~/context";
import { getRoleNames } from "~/lib/admin-roles.server";
import { openChatWith } from "~/lib/chats";
import { countUnreadMessages } from "~/lib/chats.server";
import { countUnseenNotifications } from "~/lib/community.server";
import { getOwnProfile } from "~/lib/profiles.server";
import { countUnseenPosts, markUpdatesSeen } from "~/lib/updates.server";
import { RegistrationProgressBar } from "~/components/registration-steps";
import { TunnelPage } from "~/components/tunnel-scene";
import { getWelcome, holdsComp } from "~/lib/welcome.server";
import { requireMembership } from "~/middleware/services.server";
import type { Route } from "./+types/layout";

export const middleware: Route.MiddlewareFunction[] = [requireMembership];

const onProfileEditor = (url: string) => /^\/members\/profile(\.data)?\/?$/.test(new URL(url).pathname);
const onUpdates = (url: string | URL) => /^\/members\/updates(\.data)?\/?$/.test(new URL(url).pathname);

export async function loader({ request, context }: Route.LoaderArgs) {
  const services = context.get(servicesContext);
  const { edition, isAdmin, canHost, ended } = await services.membership();
  const db = services.db();
  const userId = services.viewer!.userId;
  // Someone who's just registered sets up their profile before anything else here, even if they
  // left and came back. Checked first, so a page they don't reach isn't counted as seen. It's the
  // last step of registering, so it's in the tunnel with the others.
  const settingUp = edition !== null && (await getWelcome(db, userId, edition.id))?.step === "profile";
  if (settingUp && !onProfileEditor(request.url)) throw redirect("/members/profile");
  const comp = settingUp && edition ? await holdsComp(db, userId, edition.id) : false;
  // Opening Updates counts as seeing every post on it; elsewhere the menu counts posts since then.
  const unseen = onUpdates(request.url) ? markUpdatesSeen(db, userId).then(() => 0) : countUnseenPosts(db, userId);
  // Members see their own roles beside their name, so everyone knows who holds which.
  const [roleNames, unseenUpdates, profile, notifications, messages] = await Promise.all([
    isAdmin ? getRoleNames(db, userId) : Promise.resolve([]),
    unseen,
    getOwnProfile(db, userId),
    countUnseenNotifications(db, userId),
    // An open chat marks itself read, so the icon leaves it out.
    countUnreadMessages(db, userId, openChatWith(request.url)),
  ]);
  const me = { id: userId, name: [profile?.firstName, profile?.lastName].filter(Boolean).join(" ") || "You", avatarKey: profile?.avatarKey ?? null };
  return { editionYear: edition?.year ?? null, email: services.viewer?.email ?? null, isAdmin, canHost, scheduleClosed: ended && !isAdmin, roleNames, unseenUpdates, alerts: { notifications, messages }, me, settingUp, comp };
}

/** Recounts unseen updates, notifications and messages on every move between pages, besides the usual reloads. */
export function shouldRevalidate({ currentUrl, nextUrl, defaultShouldRevalidate }: ShouldRevalidateFunctionArgs) {
  return defaultShouldRevalidate || currentUrl.pathname !== nextUrl.pathname;
}
const sections = [
  { to: "/members", label: "Home", end: true },
  { to: "/members/updates", label: "Updates" },
  { to: "/members/schedule", label: "Schedule" },
  { to: "/members/host", label: "Host a session" },
  { to: "/members/community", label: "Community" },
  { to: "/members/content", label: "Content" },
];

/**
 * The Members area's own shell: a separate site within the site, with its own menu. None of
 * these sections appear on the public website.
 */
export default function MembersLayout({ loaderData }: Route.ComponentProps) {
  const name = loaderData.editionYear ? `Limicon ${loaderData.editionYear}` : "Limicon";
  const { pathname } = useLocation();
  const { counts, clearNotifications } = useAlertCounts(loaderData.alerts);
  if (loaderData.settingUp) {
    return (
      <TunnelPage step="profile" wide progress={<RegistrationProgressBar current="profile" reached="profile" comp={loaderData.comp} />}>
        <Outlet />
      </TunnelPage>
    );
  }
  return (
    <div className="min-h-screen bg-brand-f4f7f7 text-brand-15383f md:grid md:grid-cols-[15rem_1fr] dark:bg-brand-0b1417 dark:text-brand-e3eef0">
      <aside className="bg-brand-15383f text-warm-f3e6d7 md:min-h-screen">
        <div className="relative flex flex-wrap items-center gap-x-6 gap-y-3 px-4 py-4 md:flex-col md:items-stretch md:px-5 md:py-6">
          <Link to="/members" className="mr-auto md:mr-0">
            <span className="block text-xs font-semibold tracking-widest uppercase opacity-80">
              Members
            </span>
            <span className="block text-xl font-semibold">{name}</span>
          </Link>
          <div className="flex items-center gap-2 md:hidden">
            <NotificationBell count={counts.notifications} onSeen={clearNotifications} tone="dark" />
            <ChatMenu count={counts.messages} tone="dark" />
            <ProfileMenu me={loaderData.me} tone="dark" />
          </div>
          <nav aria-label="Members" className="w-full md:mt-6">
            <ul className="flex flex-wrap gap-x-4 gap-y-1 md:flex-col md:gap-1">
              {sections.map((section) => (
                <li key={section.to}>
                  {(section.to === "/members/host" && !loaderData.canHost) || (section.to === "/members/schedule" && loaderData.scheduleClosed) ? (
                    <HostClosed
                      className="block rounded px-2 py-1.5 font-medium md:px-3"
                      reason={loaderData.scheduleClosed ? LIMICON_ENDED : undefined}
                    >
                      {section.label}
                    </HostClosed>
                    ) : (
                    <NavLink
                      to={section.to}
                      end={section.end}
                      className={({ isActive }) =>
                        `block rounded px-2 py-1.5 font-medium md:px-3 ${
                          // All members and profiles open from Community, so it stays highlighted there.
                          isActive || (section.to === "/members/community" && /^\/members\/people(\/|$)/.test(pathname)) ?"bg-warm-f3e6d7 text-brand-15383f" : "hover:bg-white/10"
                        }`
                      }
                    >
                      {section.label}
                      {section.to === "/members/updates" && <UnseenCount count={loaderData.unseenUpdates} />}
                    </NavLink>
                  )}
                </li>
              ))}
              {loaderData.isAdmin && (
                <li className="md:mt-3">
                  <Link
                    to="/admin"
                    className="block rounded border border-warm-f3e6d7/60 px-2 py-1.5 font-semibold hover:bg-white/10 md:px-3"
                  >
                    Admin
                  </Link>
                </li>
              )}
            </ul>
          </nav>
          <div className="flex w-full flex-wrap items-center gap-x-4 gap-y-2 border-t border-white/15 pt-4 text-sm md:mt-8 md:flex-col md:items-start">
            {loaderData.email && (
              <span className="opacity-80">
                {loaderData.email}
                {loaderData.roleNames.length > 0 && (
                  <span className="mt-1 flex flex-wrap gap-1">
                    {loaderData.roleNames.map((name) => (
                      <span key={name} className="rounded-full bg-warm-f3e6d7 px-2 py-0.5 text-xs font-semibold text-brand-15383f">{name}</span>
                    ))}
                  </span>
                )}
              </span>
            )}
            <Link to="/" className="underline">
              Public website
            </Link>
            <Form method="post" action="/sign-out">
              <button type="submit" className="underline">
                Sign out
              </button>
            </Form>
          </div>
        </div>
      </aside>
      {/* One content width for every page, so each page's right edge lines up with the others'. */}
      <main className="min-w-0 px-4 py-8 md:px-10 md:pt-4 md:pb-10">
        <div className="max-w-5xl">
          <div className="mb-2 hidden items-center justify-end gap-3 md:flex">
            <NotificationBell count={counts.notifications} onSeen={clearNotifications} />
            <ChatMenu count={counts.messages} />
            <ProfileMenu me={loaderData.me} />
          </div>
          <Outlet />
        </div>
      </main>
    </div>
  );
}
