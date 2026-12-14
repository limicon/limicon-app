import { useRef } from "react";
import { Form, Link, NavLink, Outlet, useMatches } from "react-router";

import { MembersMessage } from "~/components/members-message";
import { servicesContext } from "~/context";
import { policyPath } from "~/lib/site-documents";
import { listPolicyLinks } from "~/lib/site-documents.server";
import { listMenuPages } from "~/lib/site-pages.server";
import type { Route } from "./+types/layout";

export async function loader({ context }: Route.LoaderArgs) {
  const services = context.get(servicesContext);
  const [membership, menuPages, policies] = await Promise.all([
    services.membership(),
    listMenuPages(services.db()),
    listPolicyLinks(services.db()),
  ]);
  return { signedIn: services.viewer !== null, membership, menuPages, policies };
}

export default function PublicLayout({ loaderData }: Route.ComponentProps) {
  const { signedIn, membership, menuPages, policies } = loaderData;
  // Pages on the dock at night (lib/site-pages.ts → pageLook, and the FAQ) have a white menu
  // over the photo; a page that is only the full-screen dock has no footer, so it never scrolls.
  const look = useMatches()
    .map((m) => m.loaderData as { look?: "dock" | "night" | null; dockOnly?: boolean } | undefined)
    .find((d) => d?.look);
  const night = !!look;
  const nav = night ? "lc-navlink" : "font-medium";
  return (
    <div className={`flex min-h-screen flex-col ${night ? "lc-night-page" : ""} ${look?.dockOnly ? "lc-dock-only" : ""}`}>
      <header className={night ? "lc-head" : "border-b border-gray-200 dark:border-gray-800"} data-no-light>
        <nav
          aria-label="Main"
          className={`mx-auto flex flex-wrap items-center gap-y-2 ${night ? "gap-x-1 px-[max(12px,3vw)] py-3.5 text-[0.95rem]" : "max-w-5xl gap-x-6 px-4 py-4"}`}
        >
          <Link to="/" className={night ? "lc-brand mr-auto text-base" : "mr-auto text-xl font-semibold"}>
            {night ? (
              <>
                Limicon{membership.edition && <small className="ml-2 tracking-[0.2em] opacity-80 max-sm:hidden">{membership.edition.year}</small>}
              </>
            ) : (
              "Limicon"
            )}
          </Link>
          {menuPages.map((p) => (
            <NavLink key={p.slug} to={`/${p.slug}`} className={nav}>
              {p.label}
            </NavLink>
          ))}
          <NavLink to="/faq" className={nav}>
            FAQ
          </NavLink>
          <MembersLink membership={membership} className={nav} />
          {!signedIn && (
            <NavLink to="/sign-in" className={nav}>
              Sign in
            </NavLink>
          )}
          {night && membership.status !== "member" && (
            <Link to="/tickets" className="lc-btn lc-btn-gold ml-1 min-h-9 px-4 py-1.5 text-sm">
              Register
            </Link>
          )}
          {membership.isAdmin && <AdminButton />}
        </nav>
      </header>
      <div className="flex-1">
        <Outlet />
      </div>
      <SiteFooter signedIn={signedIn} menuPages={menuPages} policies={policies} />
    </div>
  );
}

/** The way into the admin console, last in the menu and rendered only for admins. */
function AdminButton() {
  return (
    <Link
      to="/admin"
      className="rounded bg-warm-2a1e14 px-3 py-1.5 text-sm font-semibold text-warm-f3e6d7 hover:bg-warm-3d2c1e dark:bg-warm-f3e6d7 dark:text-warm-2a1e14"
    >
      Admin
    </Link>
  );
}

/**
 * The site map at the foot of every public page: the one place every policy is linked, including
 * any that admins add.
 */
function SiteFooter({
  signedIn,
  menuPages,
  policies,
}: {
  signedIn: boolean;
  menuPages: { slug: string; label: string }[];
  policies: { slug: string; title: string }[];
}) {
  const links = [
    { to: "/", label: "Home" },
    ...menuPages.map((p) => ({ to: `/${p.slug}`, label: p.label })),
    { to: "/faq", label: "FAQ" },
    { to: "/members", label: "Members" },
    ...(signedIn ? [] : [{ to: "/sign-in", label: "Sign in" }]),
    ...policies.map((p) => ({ to: policyPath(p.slug), label: p.title })),
  ];
  return (
    <footer className="mt-12 border-t border-gray-200 text-sm dark:border-gray-800">
      <nav aria-label="Site map" className="mx-auto max-w-5xl px-4 py-6">
        <ul className="flex flex-wrap gap-x-6 gap-y-2">
          {links.map((l) => (
            <li key={l.to}>
              <Link to={l.to} className="hover:underline">
                {l.label}
              </Link>
            </li>
          ))}
          {/* Members also sign out from their picture menu; this serves people without a ticket. */}
          {signedIn && (
            <li>
              <Form method="post" action="/sign-out">
                <button type="submit" className="hover:underline">Sign out</button>
              </Form>
            </li>
          )}
        </ul>
        <p className="mt-4 opacity-70">
          Questions? <a href="mailto:team@limicon.org" className="underline">team@limicon.org</a>
        </p>
      </nav>
    </footer>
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
          <button type="submit" className="rounded border border-gray-400 px-4 py-2">
            Close
          </button>
        </form>
      </dialog>
    </>
  );
}
