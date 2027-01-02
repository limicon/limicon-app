import { useEffect, useId, useRef, useState } from "react";
import { Link, NavLink, Outlet, useLocation, useMatches, useNavigate } from "react-router";

import { DIVE_EVENT, DIVE_STATE } from "~/components/dock-scene";
import { CanRegister, RegistrationClosed } from "~/components/registration-closed";
import { EARLY_DIVE_SCRIPT } from "~/lib/early-dive";
import { canRegister } from "~/lib/membership";
import { isRegisterLink, REGISTER_PATH } from "~/lib/register-link";
import { MembersMessage } from "~/components/members-message";
import { openContact } from "~/components/contact-letter";
import { SiteFooter } from "~/components/site-footer";
import { ShareLimicon } from "~/components/share-limicon";
import { wakeSound } from "~/components/site-sound";
import { servicesContext } from "~/context";
import { humanCheckKey } from "~/lib/human-check.server";
import { isRegistrationOpen } from "~/lib/registration.server";
import { wordingOf } from "~/lib/registration-wording";
import { getMemberForm } from "~/lib/form-wording.server";
import { getRegistrationWording } from "~/lib/registration-wording.server";
import { listPolicyLinks } from "~/lib/site-documents.server";
import { listMenuPages } from "~/lib/site-pages.server";
import type { Route } from "./+types/layout";

export async function loader({ context }: Route.LoaderArgs) {
  const services = context.get(servicesContext);
  const mayRegister = services.membership().then(async ({ status, edition }) =>
    canRegister(status, status !== "member" && !!edition && (await isRegistrationOpen(services.db(), edition.id))));
  const [membership, registering, menuPages, policies, contact] = await Promise.all([
    services.membership(),
    mayRegister,
    listMenuPages(services.db()),
    listPolicyLinks(services.db()),
    getMemberForm(services.db(), "contact"),
  ]);
  // Only the box that says registration hasn't opened needs it.
  const closedWording = registering ? null : wordingOf(await getRegistrationWording(services.db()), "start");
  return { signedIn: services.viewer !== null, membership, canRegister: registering, closedWording, menuPages, policies, contact: { wording: contact.wording, additions: contact.additions }, humanCheckKey: humanCheckKey(services.settings), nonce: services.nonce };
}

export default function PublicLayout({ loaderData }: Route.ComponentProps) {
  const { signedIn, membership, menuPages, policies } = loaderData;
  // Pages on the dock at night (lib/site-pages.ts → pageLook, and the FAQ) have a white menu
  // over the photo; a page that is only the full-screen dock has no footer, so it never scrolls.
  // Registration, in the tunnel under the dock, has the same menu and no footer.
  const look = useMatches()
    .map((m) => m.loaderData as { look?: "dock" | "night" | "tunnel" | null; dockOnly?: boolean } | undefined)
    .find((d) => d?.look);
  const night = !!look;
  const nav = night ? "lc-navlink" : "font-medium";
  // For anyone without a ticket, except while they're registering.
  const showRegister = look?.look !== "tunnel" && membership.status !== "member";
  const registerButton = "lc-btn lc-btn-gold min-h-9 px-4 py-1.5 text-sm";
  // Below lg the pages fold into a Menu button, so the menu fits on one line however many pages
  // admins add; Register stays beside it, and from lg it's between Contact and Members. The menu
  // folds again on each new page and on Escape. Each Register sits in a span that hides it, since
  // lc-btn sets its own display.
  const [menuOpen, setMenuOpen] = useState(false);
  const menuId = useId();
  const { pathname } = useLocation();
  useEffect(() => setMenuOpen(false), [pathname]);
  useEffect(() => {
    if (!menuOpen) return;
    const close = (e: KeyboardEvent) => e.key === "Escape" && setMenuOpen(false);
    addEventListener("keydown", close);
    return () => removeEventListener("keydown", close);
  }, [menuOpen]);
  // Every Register link dives in from the dock: here if the dock is on this page, else from the
  // home page's dock after going back to it. Caught before the link's own navigation.
  const navigate = useNavigate();
  const onClickCapture = (e: React.MouseEvent) => {
    if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.defaultPrevented) return;
    const a = (e.target as HTMLElement).closest?.("a[href]") as HTMLAnchorElement | null;
    if (!a || a.target === "_blank" || !isRegisterLink(a.href, location.origin) || pathname === REGISTER_PATH) return;
    e.preventDefault();
    if (document.querySelector(".lc-dock")) dispatchEvent(new Event(DIVE_EVENT));
    else {
      wakeSound();
      void navigate("/", { state: { [DIVE_STATE]: true } });
    }
  };
  // Back home to dive, but the home page has no dock: go straight to registering.
  const state = useLocation().state as Record<string, unknown> | null;
  useEffect(() => {
    if (!state?.[DIVE_STATE]) return;
    const t = setTimeout(() => {
      if (!document.querySelector(".lc-dock")) void navigate(REGISTER_PATH, { replace: true });
    }, 600);
    return () => clearTimeout(t);
  }, [state, navigate]);
  return (
    <CanRegister value={loaderData.canRegister}>
    {/* Browsers hide a nonce once it's read, so the page's copy never matches. */}
    {look?.look === "dock" && loaderData.canRegister && <script nonce={loaderData.nonce} suppressHydrationWarning dangerouslySetInnerHTML={{ __html: EARLY_DIVE_SCRIPT }} />}
    <div
      onClickCapture={onClickCapture}
      className={`${loaderData.canRegister ? "" : "lc-reg-closed"} flex min-h-screen flex-col ${night ? "lc-night-page" : ""} ${look?.dockOnly || look?.look === "tunnel" ? "lc-dock-only" : ""}`}
    >
      <header className={night ? "lc-head" : "border-b border-gray-200 dark:border-gray-800"} data-no-light>
        <nav
          aria-label="Main"
          className={`relative mx-auto flex items-center gap-y-2 lg:flex-wrap ${night ? "gap-x-1 px-[max(12px,3vw)] py-3.5 text-[0.95rem]" : "max-w-5xl gap-x-1 px-3 py-4 sm:gap-x-3 sm:px-4 lg:gap-x-6"}`}
        >
          {night ? (
            <span className="mr-auto flex items-baseline gap-2">
              <Link to="/" className="lc-wordmark lc-brand">Limicon</Link>
              {membership.edition && <small className="tracking-[0.2em] opacity-80 max-sm:hidden">{membership.edition.year}</small>}
            </span>
          ) : (
            <Link to="/" className="mr-auto text-xl font-semibold">Limicon</Link>
          )}
          {showRegister && <span className="ml-1 lg:hidden"><Link to={REGISTER_PATH} className={registerButton}>Register</Link></span>}
          <button
            type="button"
            aria-expanded={menuOpen}
            aria-controls={menuId}
            onClick={() => setMenuOpen((o) => !o)}
            className={`ml-1 inline-flex min-h-9 items-center gap-2 lg:hidden ${night ? "lc-navlink border-white/55" : "rounded-lg border border-gray-400 px-3 py-1.5 font-medium dark:border-gray-600"}`}
          >
            <span aria-hidden="true" className="text-lg leading-none">{menuOpen ? "✕" : "☰"}</span>
            Menu
          </button>
          {/* On lg screens the wrapper drops away and its links sit in the menu's row. */}
          <div
            id={menuId}
            className={`${menuOpen ? "flex" : "hidden"} lg:contents max-lg:absolute max-lg:right-2 max-lg:top-full max-lg:z-50 max-lg:min-w-[14rem] max-lg:flex-col max-lg:items-stretch max-lg:gap-1 max-lg:p-2 max-lg:shadow-xl ${night ? "max-lg:rounded-2xl max-lg:border max-lg:border-white/25 max-lg:bg-[rgba(2,4,12,0.92)] max-lg:backdrop-blur" : "max-lg:rounded-lg max-lg:border max-lg:border-gray-200 max-lg:bg-white max-lg:[&>*]:px-3 max-lg:[&>*]:py-2 dark:max-lg:border-gray-800 dark:max-lg:bg-gray-950"}`}
          >
            {menuPages.map((p) => (
              <NavLink key={p.slug} to={`/${p.slug}`} className={nav}>
                {p.label}
              </NavLink>
            ))}
            <NavLink to="/faq" className={nav}>
              FAQ
            </NavLink>
            {/* Opens the footer's Contact the Organizing Team letter; without JavaScript, the link goes to the home page. */}
            <a
              href="/#contact"
              className={nav}
              aria-haspopup="dialog"
              onClick={(event) => {
                event.preventDefault();
                openContact();
              }}
            >
              Contact
            </a>
            {showRegister && <span className="mx-1 max-lg:hidden"><Link to={REGISTER_PATH} className={registerButton}>Register</Link></span>}
            <MembersLink membership={membership} className={nav} />
            {!signedIn && (
              <NavLink to="/sign-in" className={nav}>
                Sign in
              </NavLink>
            )}
            {membership.isAdmin && <AdminButton />}
          </div>
        </nav>
      </header>
      <div id="content" className="flex-1">
        <Outlet />
      </div>
      <SiteFooter signedIn={signedIn} isMember={membership.status === "member"} menuPages={menuPages} policies={policies} contact={loaderData.contact} />
      {loaderData.closedWording && <RegistrationClosed wording={loaderData.closedWording} />}
      <ShareLimicon />
    </div>
    </CanRegister>
  );
}

/** The way into the admin console, last in the menu and rendered only for admins. */
function AdminButton() {
  return (
    <Link
      to="/admin"
      className="rounded-lg bg-warm-2a1e14 px-3 py-1.5 text-center text-sm lg:order-2 font-semibold text-warm-f3e6d7 hover:bg-warm-3d2c1e dark:bg-warm-f3e6d7 dark:text-warm-2a1e14"
    >
      Admin
    </Link>
  );
}

/**
 * The menu's one way into the Members area. Members go straight in; everyone else gets a pop-up
 * explaining that a ticket is needed. Without JavaScript the link still works: the Members area
 * sends them to the same message on its own page.
 */
function MembersLink({ membership, className }: { membership: Route.ComponentProps["loaderData"]["membership"]; className: string }) {
  const dialog = useRef<HTMLDialogElement>(null);

  if (membership.status === "member") {
    return (
      <Link to="/members" className={className}>
        Members
      </Link>
    );
  }

  return (
    <>
      <a
        href="/members"
        className={className}
        aria-haspopup="dialog"
        onClick={(event) => {
          event.preventDefault();
          dialog.current?.showModal();
        }}
      >
        Members
      </a>
      <dialog
        ref={dialog}
        aria-labelledby="members-dialog-title"
        className="m-auto w-[min(32rem,calc(100%-2rem))] rounded-lg p-6 text-gray-900 [text-shadow:none] backdrop:bg-black/50 dark:bg-gray-900 dark:text-gray-100"
        onClick={(event) => {
          // A click on the backdrop lands on the dialog itself: close it.
          if (event.target === event.currentTarget) event.currentTarget.close();
        }}
      >
        <MembersMessage
          status={membership.status}
          selfDeactivated={membership.selfDeactivated}
          editionYear={membership.edition?.year ?? null}
          headingId="members-dialog-title"
        />
        <form method="dialog" className="mt-6 text-right">
          <button type="submit" className="rounded-lg border border-gray-400 px-4 py-2">
            Close
          </button>
        </form>
      </dialog>
    </>
  );
}
