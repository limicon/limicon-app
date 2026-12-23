import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { Link, NavLink, Outlet, redirect, useLocation, useMatches, type ShouldRevalidateFunctionArgs } from "react-router";

import "~/components/members-sky.css";
import { ExperienceContext, ExperiencePicker, saveExperience, usePhone, type ExperienceControls } from "~/components/experience-picker";
import { ChatMenu, NotificationBell, useAlertCounts } from "~/components/header-alerts";
import { HostClosed, LIMICON_ENDED } from "~/components/host-closed";
import { ProfileMenu } from "~/components/profile-menu";
import { ToShareCount, UnseenCount } from "~/components/unseen-count";
import { screenWidth, track } from "~/components/use-analytics";
import { servicesContext } from "~/context";
import { isDaylightAt, shownExperience, type Experience } from "~/lib/experience";
import { getRoleNames } from "~/lib/admin-roles.server";
import { customFormPath } from "~/lib/custom-forms";
import { listCustomForms } from "~/lib/custom-forms.server";
import { FEEDBACK_FORM_IDS, FEEDBACK_KIND_LIST, FEEDBACK_KINDS } from "~/lib/feedback";
import { countFeedback } from "~/lib/feedback.server";
import { hiddenForms } from "~/lib/form-wording.server";
import { placeFor } from "~/lib/immersive";
import { openChatWith } from "~/lib/chats";
import { countUnreadMessages } from "~/lib/chats.server";
import { countUnseenNotifications } from "~/lib/community.server";
import { getOwnProfile } from "~/lib/profiles.server";
import { countUnseenPosts, markUpdatesSeen } from "~/lib/updates.server";
import { PageImageLink, usePageImagePeek } from "~/components/page-image-peek";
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
  // After the counts rather than alongside them: a Worker invocation can hold only a few database
  // connections at once, and the page's own loader is querying too.
  const [feedback, hidden, custom] = await Promise.all([
    edition ? countFeedback(db, userId, edition.id) : Promise.resolve(null),
    hiddenForms(db),
    listCustomForms(db),
  ]);
  // The menu lists each form a member can fill in: a feedback form once a session they could answer
  // it for has ended, the shown forms admins added, and the Incident Report. Admins can hide any.
  const forms = [
    ...FEEDBACK_KIND_LIST.filter((kind) => (feedback?.[kind].sessions ?? 0) > 0 && !hidden.includes(FEEDBACK_FORM_IDS[kind]))
      .map((kind) => ({ to: `/members/feedback/${kind}`, label: FEEDBACK_KINDS[kind].menu, pending: feedback![kind].pending })),
    ...custom.filter((form) => form.shown).map((form) => ({ to: customFormPath(form.slug), label: form.title, pending: 0 })),
    ...(hidden.includes("incident") ? [] : [{ to: "/members/incident", label: "Incident Report", pending: 0 }]),
  ];
  const me = { id: userId, name: [profile?.firstName, profile?.lastName].filter(Boolean).join(" ") || "You", avatarKey: profile?.avatarKey ?? null };
  return { editionYear: edition?.year ?? null, email: services.viewer?.email ?? null, isAdmin, canHost, scheduleClosed: ended && !isAdmin, roleNames, unseenUpdates, alerts: { notifications, messages }, me, experience: profile?.experience ?? null, forms, feedback, settingUp, comp };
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
  { to: "/members/community", label: "Discussions" },
  { to: "/members/people", label: "Members" },
  { to: "/members/content", label: "Content" },
];

/**
 * Dreamy's photos for the member's own time of day, rechecked every minute. Night until the page is
 * running. A screen held upright has its own. The knot and the waterline sit in the same spot by
 * day and by night, so only the light changes.
 */
function useDreamyPhoto() {
  const [day, setDay] = useState(false);
  useEffect(() => {
    const check = () => setDay(isDaylightAt(new Date()));
    check();
    const timer = setInterval(check, 60_000);
    return () => clearInterval(timer);
  }, []);
  const photo = `/images/members/dreamy-${day ? "day" : "night"}`;
  return { wide: `${photo}.jpg`, upright: `${photo}-phone.jpg` };
}

/**
 * A menu that drops open from its button: Immersive's Doorways and the phone's ☰, both listing
 * every page, as on Simple's side menu. It closes once a page in it is chosen, on Escape, and on a
 * click outside it.
 */
function DropMenu({ summary, label, className, panelClassName, children }: {
  summary: ReactNode;
  label?: string;
  className: string;
  panelClassName: string;
  children: ReactNode;
}) {
  const menu = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    const close = (event: Event) => {
      const details = menu.current;
      if (!details?.open) return;
      if (event instanceof KeyboardEvent) {
        if (event.key !== "Escape") return;
        details.open = false;
        details.querySelector("summary")?.focus();
      } else if (!details.contains(event.target as Node)) {
        details.open = false;
      }
    };
    document.addEventListener("pointerdown", close);
    document.addEventListener("keydown", close);
    return () => {
      document.removeEventListener("pointerdown", close);
      document.removeEventListener("keydown", close);
    };
  }, []);
  return (
    <details
      ref={menu}
      className={className}
      onClick={(event) => {
        if ((event.target as HTMLElement).closest("a")) event.currentTarget.open = false;
      }}
    >
      <summary aria-label={label} data-tour={label ? "menu" : undefined}>{summary}</summary>
      <div className={`mem-side text-white ${panelClassName}`}>{children}</div>
    </details>
  );
}

/**
 * The member's chosen experience and the slider's preview of others. The page shows the preview
 * while the slider is up and the choice otherwise.
 */
function useExperienceControls(saved: Experience | null): ExperienceControls & { shown: number; picker: boolean; openPicker: () => void; closePicker: () => void } {
  const [chosen, setChosen] = useState(saved);
  const [previewing, setPreviewing] = useState<number | null>(null);
  const [picker, setPicker] = useState(false);
  const phone = usePhone();
  const preview = useCallback((position: number | null) => setPreviewing(position), []);
  const choose = useCallback((experience: Experience) => {
    setChosen(experience);
    void saveExperience(experience);
    track("experience_chosen", { width: screenWidth(), view: experience });
  }, []);
  return useMemo(() => ({
    chosen,
    preview,
    previewing,
    choose,
    shown: previewing ?? shownExperience(chosen, phone),
    immersive: (previewing ?? shownExperience(chosen, phone)) === 2,
    picker,
    openPicker: () => setPicker(true),
    closePicker: () => setPicker(false),
  }), [chosen, preview, choose, previewing, picker, phone]);
}

/**
 * The Members area's own shell: a separate site within the site, with its own menu. None of
 * these sections appear on the public website.
 */
export default function MembersLayout({ loaderData }: Route.ComponentProps) {
  const name = loaderData.editionYear ? `Limicon ${loaderData.editionYear}` : "Limicon";
  const { counts, clearNotifications } = useAlertCounts(loaderData.alerts);
  const experience = useExperienceControls(loaderData.experience);
  const peek = usePageImagePeek();
  const dreamyPhoto = useDreamyPhoto();
  // Members home's widgets sit straight on the sky; every other page sits on the glass sheet.
  const bare = useMatches().some((match) => (match.handle as { bare?: boolean } | undefined)?.bare);
  // Dreamy is Simple's layout over the photo; Immersive has a shell of its own below.
  const photoOpacity = experience.shown === 1 ? 1 : 0;
  const place = placeFor(useLocation().pathname);
  // The Incident Report is in the profile menu, on every page, so the menu leaves it out.
  const menuForms = loaderData.forms.filter((form) => form.to !== "/members/incident");
  const menu = (
    <nav aria-label="Members" className="w-full md:mt-6">
      <ul className="flex flex-wrap gap-x-4 gap-y-1 md:flex-col md:gap-1">
        {sections.map((section) => (
          <li key={section.to} data-tour={section.to.split("/")[2]}>
            {(section.to === "/members/host" && !loaderData.canHost) || (section.to === "/members/schedule" && loaderData.scheduleClosed) ? (
              <HostClosed
                className="block rounded-lg px-2 py-1.5 font-medium md:px-3"
                reason={loaderData.scheduleClosed ? LIMICON_ENDED : undefined}
              >
                {section.label}
              </HostClosed>
              ) : (
              <NavLink
                to={section.to}
                end={section.end}
                className={({ isActive }) =>
                  `block rounded-lg px-2 py-1.5 font-medium md:px-3 ${
                    isActive ? "mem-current" : "hover:bg-white/15"
                  }`
                }
              >
                {section.label}
                {section.to === "/members/updates" && <UnseenCount count={loaderData.unseenUpdates} />}
              </NavLink>
            )}
          </li>
        ))}
        {menuForms.map((form, i) => (
          <li key={form.to} className={i === 0 ? "md:mt-3 md:border-t md:border-white/15 md:pt-3" : undefined}>
            <NavLink
              to={form.to}
              className={({ isActive }) => `block rounded-lg px-2 py-1.5 font-medium md:px-3 ${isActive ? "mem-current" : "hover:bg-white/15"}`}
            >
              {form.label}
              <ToShareCount count={form.pending} />
            </NavLink>
          </li>
        ))}
        {loaderData.isAdmin && (
          <li className="md:mt-3">
            <Link
              to="/admin"
              className="block rounded-lg border border-white/60 px-2 py-1.5 font-semibold hover:bg-white/10 md:px-3"
            >
              Admin
            </Link>
          </li>
        )}
      </ul>
    </nav>
  );
  const account = (
    <div className="flex w-full flex-wrap items-center gap-x-4 gap-y-2 border-t border-white/15 pt-4 text-sm md:mt-8 md:flex-col md:items-start">
      {loaderData.email && (
        <span className="opacity-80">
          {loaderData.email}
          {loaderData.roleNames.length > 0 && (
            <span className="mt-1 flex flex-wrap gap-1">
              {loaderData.roleNames.map((name) => (
                <span key={name} className="mem-current rounded-full px-2 py-0.5 text-xs font-semibold">{name}</span>
              ))}
            </span>
          )}
        </span>
      )}
    </div>
  );
  const knot = <Link to="/" className="mem-knot" aria-label="Limicon public website" title="Limicon public website" />;
  const people = (
    <>
      <div data-tour="bell"><NotificationBell count={counts.notifications} onSeen={clearNotifications} tone="dark" /></div>
      <div data-tour="chats"><ChatMenu count={counts.messages} tone="dark" /></div>
      <div data-tour="profile">
        <ProfileMenu
          me={loaderData.me}
          tone="dark"
          onChangeExperience={experience.openPicker}
          incident={loaderData.forms.some((form) => form.to === "/members/incident")}
          // Immersive has no doorway for Members and no side menu, so its way there is here.
          members={experience.immersive}
        />
      </div>
    </>
  );
  const icons = (
    <>
      {knot}
      {people}
    </>
  );
  if (loaderData.settingUp) {
    return (
      <TunnelPage step="profile" wide progress={<RegistrationProgressBar current="profile" reached="profile" comp={loaderData.comp} />}>
        <Outlet />
      </TunnelPage>
    );
  }
  if (experience.immersive) {
    return (
      <ExperienceContext.Provider value={experience}>
        <div className="mem-imm min-h-screen text-brand-15383f dark:text-brand-e3eef0">
          {place && (
            <div key={place.place} className="mem-place" aria-hidden="true" style={{ "--fx": `${place.focus}%` } as CSSProperties}>
              <img src={place.src} alt="" />
            </div>
          )}
          <header className="mem-imm-top">
            {place ? (
              <Link to="/members" className="mem-pill">← Members home</Link>
            ) : (
              <Link to="/members" className="mem-wordmark">{name}</Link>
            )}
            <div className="mem-imm-icons">
              {/* Members home is the doorways themselves, so only the other pages have the menu. */}
              {place && (
                <DropMenu summary={<span className="mem-pill">Doorways</span>} className="mem-imm-places" panelClassName="mem-imm-places-panel">
                  {menu}
                  <div className="mt-4">{account}</div>
                </DropMenu>
              )}
              {loaderData.isAdmin && <Link to="/admin" className="mem-pill">Admin</Link>}
              {icons}
            </div>
          </header>
          <main id="content" className={place ? "mem-imm-main" : undefined}>
            <div className={bare ? "" : "mem-sheet px-4 py-6 md:px-8 md:py-8"}>
              <Outlet />
            </div>
          </main>
          {place && (peek.exit ?? <PageImageLink className="mem-peek-open" onClick={peek.show} />)}
          {experience.picker && <ExperiencePicker first={false} onClose={experience.closePicker} />}
        </div>
      </ExperienceContext.Provider>
    );
  }
  return (
    <ExperienceContext.Provider value={experience}>
    <div className={`mem-sky ${experience.shown === 0 ? "mem-simple " : ""}min-h-screen text-brand-15383f md:grid md:grid-cols-[15rem_1fr] dark:text-brand-e3eef0`}>
      <div className="mem-sky-lights" aria-hidden="true">
        <i className="a" />
        <i className="b" />
        <i className="c" />
        <i className="d" />
        <b />
      </div>
      {photoOpacity > 0 && (
        <picture aria-hidden="true" className="mem-photo" style={{ opacity: photoOpacity }}>
          <source media="(orientation: portrait)" srcSet={dreamyPhoto.upright} />
          <img src={dreamyPhoto.wide} alt="" />
        </picture>
      )}
      {/* Phones: ☰ with every page on the left; the bell, chats and profile on the right. */}
      <header className="mem-phone-bar md:hidden">
        <DropMenu
          label="Menu"
          summary={<span className="mem-burger" aria-hidden="true"><i /><i /><i /></span>}
          className="mem-phone-menu"
          panelClassName="mem-phone-menu-panel"
        >
          <Link to="/members" className="mb-3 block">
            <span className="block text-xs font-semibold tracking-widest uppercase opacity-80">Members</span>
            <span className="mem-wordmark mt-1 block text-xl font-semibold">{name}</span>
          </Link>
          {menu}
          <Link to="/" className="mt-3 block rounded-lg border-t border-white/15 px-2 pt-3 pb-1.5 font-medium hover:bg-white/15">
            Limicon home page
          </Link>
          <div className="mt-3">{account}</div>
          {photoOpacity > 0 && <PageImageLink className="mem-peek-menu mt-3" onClick={peek.show} />}
        </DropMenu>
        <div className="ml-auto flex items-center gap-2">{people}</div>
      </header>
      <aside className="mem-side hidden text-white md:sticky md:top-0 md:block md:h-screen md:overflow-y-auto">
        <div className="relative flex min-h-full flex-col items-stretch gap-y-3 px-5 py-6">
          <Link to="/members">
            <span className="block text-xs font-semibold tracking-widest uppercase opacity-80">
              Members
            </span>
            <span className="mem-wordmark mt-1 block text-xl font-semibold">{name}</span>
          </Link>
          {menu}
          {account}
          {/* Dreamy's photo is the same on every page, so its link sits quietly at the foot of the menu. */}
          {photoOpacity > 0 && <PageImageLink className="mem-peek-menu mt-auto" onClick={peek.show} />}
        </div>
      </aside>
      {/* One content width for every page, so edges line up page to page, centered so the gaps beside it match. */}
      <main id="content" className="min-w-0 px-3 py-4 md:px-8 md:pt-4 md:pb-10">
        <div className="mx-auto max-w-5xl">
          <div className="mb-3 hidden items-center justify-end gap-3 text-white md:flex">{icons}</div>
          <div className={bare ? "" : "mem-sheet px-4 py-6 md:px-8 md:py-8"}>
            <Outlet />
          </div>
        </div>
      </main>
      {peek.exit}
      {experience.picker && <ExperiencePicker first={false} onClose={experience.closePicker} />}
    </div>
    </ExperienceContext.Provider>
  );
}
