import { useId } from "react";
import { Form, Link } from "react-router";

import { ContactLetter, openContact, type ContactForm } from "~/components/contact-letter";
import { openShare } from "~/components/share-limicon";
import { TEAM_EMAIL } from "~/lib/contact";
import { policyPath } from "~/lib/site-documents";

type FooterItem = { to: string; label: string };

/**
 * The foot of every public page: the contact lines from limicon.org's own footer, the Contact the
 * Organizing Team pop-up, and the site map, the one place every policy is linked, including any
 * that admins add. White on see-through black, in the dock's fonts and gold button (app.css → .lc-foot).
 */
export function SiteFooter({
  signedIn,
  isMember,
  menuPages,
  policies,
  contact,
}: {
  signedIn: boolean;
  isMember: boolean;
  menuPages: { slug: string; label: string }[];
  policies: { slug: string; title: string }[];
  /** The contact form, as admins worded it and with the questions they added. */
  contact: ContactForm;
}) {
  const site: FooterItem[] = [
    { to: "/", label: "Home" },
    ...menuPages.map((p) => ({ to: `/${p.slug}`, label: p.label })),
    { to: "/faq", label: "FAQ" },
    { to: "/accessibility", label: "Accessibility" },
  ];
  const members: FooterItem[] = [
    { to: "/members", label: "Members area" },
    ...(isMember ? [{ to: "/members/incident", label: "Incident Report" }] : []),
    ...(signedIn ? [] : [{ to: "/sign-in", label: "Sign in" }]),
  ];
  const conduct = policies.find((p) => p.slug === "conduct");
  const privacy = policies.find((p) => p.slug === "privacy");

  return (
    // Its own layer, above the night pages' background and darkness (app.css → .lc-night), and
    // below an opened bottle message (z-50) and the star's sparks (z-60). The usual pointer, not the star.
    <footer data-no-light className="lc-foot relative z-[45] mt-12 text-sm text-white">
      <div className="mx-auto max-w-5xl px-4 py-10">
        <h2 className="lc-wordmark lc-foot-title mb-8 w-fit">Limicon</h2>
        <div className="grid gap-10 md:grid-cols-2">
        <section aria-label="Contact" className="grid content-start gap-3">
          <p>
            Have a question not in the{" "}
            <FooterLink to="/faq">FAQ</FooterLink>
            {privacy && <>, <FooterLink to={policyPath(privacy.slug)}>{privacy.title}</FooterLink></>}
            {conduct && <>, or <FooterLink to={policyPath(conduct.slug)}>{conduct.title}</FooterLink></>}?
          </p>
          <p>Want to share a suggestion, concern, or get involved?</p>
          <p>Hesitant due to <FooterLink to="/accessibility">accessibility</FooterLink> concerns?</p>
          <p>Not sure who left that weird manuscript under your pillow?</p>
          <div>
            <button type="button" aria-haspopup="dialog" onClick={openContact} className="lc-btn lc-btn-gold mt-2">
              {contact.wording.title}
            </button>
          </div>
          <ContactLetter {...contact} />
          <div>
            <button type="button" aria-haspopup="dialog" onClick={openShare} className="lc-btn lc-btn-ghost">Share Limicon</button>
          </div>
        </section>

        <div aria-label="Site map" role="group" className="grid content-start gap-8 sm:grid-cols-3">
        <FooterColumn title="Site" links={site} />
        <FooterColumn title="Members" links={members}>
          {/* Members also sign out from their picture menu; this serves people without a ticket. */}
          {signedIn && (
            <li>
              <Form method="post" action="/sign-out">
                <button type="submit" className="hover:underline">Sign out</button>
              </Form>
            </li>
          )}
        </FooterColumn>
        <FooterColumn title="Policies" links={policies.map((p) => ({ to: policyPath(p.slug), label: p.title }))} />
        </div>
        </div>
      </div>
      <div className="border-t border-white/20">
        <p className="mx-auto max-w-5xl px-4 py-4">
          © {new Date().getFullYear()} Limicon ·{" "}
          <a href={`mailto:${TEAM_EMAIL}`} className="underline">{TEAM_EMAIL}</a>
        </p>
      </div>
    </footer>
  );
}

function FooterLink({ to, children }: { to: string; children: React.ReactNode }) {
  return <Link to={to} className="underline underline-offset-2 hover:opacity-85">{children}</Link>;
}

function FooterColumn({ title, links, children }: { title: string; links: FooterItem[]; children?: React.ReactNode }) {
  const headingId = useId();
  if (!links.length && !children) return null;
  return (
    <nav aria-labelledby={headingId}>
      <h3 id={headingId}>{title}</h3>
      <ul className="grid gap-2">
        {links.map((l) => (
          <li key={l.to}>
            <Link to={l.to} className="hover:underline">{l.label}</Link>
          </li>
        ))}
        {children}
      </ul>
    </nav>
  );
}
