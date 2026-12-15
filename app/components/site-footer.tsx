import { useEffect, useId, useRef, useState } from "react";
import { Form, Link, useFetcher, useLocation } from "react-router";

import { CONCERN_SUBJECT, CONTACT_LIMITS, CONTACT_SUBJECTS, HONEYPOT_FIELD, TEAM_EMAIL, type ContactErrors } from "~/lib/contact";
import { policyPath } from "~/lib/site-documents";

type FooterItem = { to: string; label: string };

/**
 * The foot of every public page: the contact lines from limicon.org's own footer, the Contact the
 * Organizing Team pop-up, and the site map, the one place every policy is linked, including any
 * that admins add. Colors and fonts come from the site theme.
 */
export function SiteFooter({
  signedIn,
  isMember,
  menuPages,
  policies,
}: {
  signedIn: boolean;
  isMember: boolean;
  menuPages: { slug: string; label: string }[];
  policies: { slug: string; title: string }[];
}) {
  const site: FooterItem[] = [
    { to: "/", label: "Home" },
    ...menuPages.map((p) => ({ to: `/${p.slug}`, label: p.label })),
    { to: "/faq", label: "FAQ" },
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
    <footer data-no-light className="relative z-[45] mt-12 bg-brand-1c3a40 text-sm text-white">
      <div className="mx-auto grid max-w-5xl gap-10 px-4 py-10 md:grid-cols-[1.4fr_1fr_1fr_1fr]">
        <section aria-labelledby="footer-contact" className="grid content-start gap-3">
          <h2 id="footer-contact" className="text-lg font-semibold tracking-wide">
            Limicon
          </h2>
          <p>
            Have a question not in the{" "}
            <FooterLink to="/faq">FAQ</FooterLink>
            {privacy && <>, <FooterLink to={policyPath(privacy.slug)}>{privacy.title}</FooterLink></>}
            {conduct && <>, or <FooterLink to={policyPath(conduct.slug)}>{conduct.title}</FooterLink></>}?
          </p>
          <p>Want to share a suggestion, concern, or get involved?</p>
          <p>Hesitant due to accessibility concerns?</p>
          <p>Not sure who left that weird manuscript under your pillow?</p>
          <ContactButton isMember={isMember} />
        </section>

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
      <div className="border-t border-white/25">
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
      <h2 id={headingId} className="mb-3 text-xs font-semibold uppercase tracking-widest">
        {title}
      </h2>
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

type ContactResult = { sent: true } | { errors: ContactErrors } | { error: string };

/**
 * Contact the Organizing Team: a pop-up form that emails team@. Without JavaScript the button
 * can't open it, so the email address beside it still works. /contact (limicon.org's old contact
 * page) lands on the home page with it open.
 */
function ContactButton({ isMember }: { isMember: boolean }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const form = useRef<HTMLFormElement>(null);
  const fetcher = useFetcher<ContactResult>();
  const location = useLocation();
  const [subject, setSubject] = useState("");
  const [sentShown, setSentShown] = useState(false);
  // The form is on the page only while the pop-up is open, so its fields never stand beside the
  // page's own, such as sign-in's Email box.
  const [isOpen, setIsOpen] = useState(false);
  const ids = { title: useId(), name: useId(), email: useId(), subject: useId(), message: useId(), note: useId() };

  const result = fetcher.data;
  const errors = result && "errors" in result ? result.errors : {};
  const failed = result && "error" in result ? result.error : null;
  const sending = fetcher.state !== "idle";

  useEffect(() => {
    if (location.hash === "#contact") {
      setIsOpen(true);
      dialog.current?.showModal();
    }
  }, [location.hash]);

  useEffect(() => {
    if (fetcher.state === "idle" && result && "sent" in result) {
      form.current?.reset();
      setSubject("");
      setSentShown(true);
    }
  }, [fetcher.state, result]);

  function open() {
    setSentShown(false);
    setIsOpen(true);
    dialog.current?.showModal();
  }

  const field = "mt-1 w-full rounded-[var(--site-radius)] border border-gray-400 bg-white px-3 py-2 text-gray-900 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-100";
  const errorText = (id: string, text?: string) =>
    text ? <p id={id} className="mt-1 text-sm text-red-700 dark:text-red-400">{text}</p> : null;

  return (
    <>
      <div>
        <button
          type="button"
          aria-haspopup="dialog"
          onClick={open}
          className="mt-2 rounded-[var(--site-radius)] bg-white px-4 py-2 font-semibold text-brand-1c3a40 hover:bg-white/85"
        >
          Contact the Organizing Team
        </button>
      </div>
      <dialog
        ref={dialog}
        aria-labelledby={ids.title}
        className="m-auto max-h-[calc(100%-2rem)] w-[min(34rem,calc(100%-2rem))] rounded-lg p-6 text-left text-base text-gray-900 backdrop:bg-black/50 dark:bg-gray-900 dark:text-gray-100"
        onClose={() => setIsOpen(false)}
        onClick={(event) => {
          // A click on the backdrop lands on the dialog itself: close it.
          if (event.target === event.currentTarget) event.currentTarget.close();
        }}
      >
        {isOpen && <>
        <h2 id={ids.title} className="text-2xl font-semibold">Contact the Organizing Team</h2>

        {sentShown ? (
          <div className="mt-4 grid gap-4">
            <p role="status">Thanks, your message is on its way. We'll reply to the email address you gave.</p>
            <form method="dialog" className="text-right">
              <button type="submit" className="rounded border border-gray-400 px-4 py-2">Close</button>
            </form>
          </div>
        ) : (
          <fetcher.Form ref={form} method="post" action="/contact" className="mt-4 grid gap-4" noValidate>
            <IncidentNote id={ids.note} isMember={isMember} prominent={subject === CONCERN_SUBJECT} />
            <p className="text-sm opacity-80">All fields are required.</p>

            <div>
              <label htmlFor={ids.name} className="font-medium">Name</label>
              <input id={ids.name} name="name" required autoComplete="name" maxLength={CONTACT_LIMITS.name}
                aria-invalid={!!errors.name} aria-describedby={errors.name ? `${ids.name}-error` : undefined} className={field} />
              {errorText(`${ids.name}-error`, errors.name)}
            </div>
            <div>
              <label htmlFor={ids.email} className="font-medium">Email address</label>
              <input id={ids.email} name="email" type="email" required autoComplete="email"
                aria-invalid={!!errors.email} aria-describedby={errors.email ? `${ids.email}-error` : undefined} className={field} />
              {errorText(`${ids.email}-error`, errors.email)}
            </div>
            <div>
              <label htmlFor={ids.subject} className="font-medium">Subject</label>
              <select id={ids.subject} name="subject" required value={subject} onChange={(e) => setSubject(e.target.value)}
                aria-invalid={!!errors.subject}
                aria-describedby={[errors.subject ? `${ids.subject}-error` : "", subject === CONCERN_SUBJECT ? ids.note : ""].filter(Boolean).join(" ") || undefined}
                className={field}>
                <option value="" disabled>Choose a subject</option>
                {CONTACT_SUBJECTS.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
              </select>
              {errorText(`${ids.subject}-error`, errors.subject)}
            </div>
            <div>
              <label htmlFor={ids.message} className="font-medium">Message</label>
              <textarea id={ids.message} name="message" required rows={6} maxLength={CONTACT_LIMITS.message}
                aria-invalid={!!errors.message} aria-describedby={errors.message ? `${ids.message}-error` : undefined} className={field} />
              {errorText(`${ids.message}-error`, errors.message)}
            </div>
            {/* Only bots fill this in: it's off screen and skipped by keyboard and screen readers. */}
            <div aria-hidden="true" className="absolute -left-[9999px] h-px w-px overflow-hidden">
              <label>Website <input name={HONEYPOT_FIELD} tabIndex={-1} autoComplete="off" /></label>
            </div>

            {failed && <p role="alert" className="text-red-700 dark:text-red-400">{failed}</p>}

            <div className="flex justify-end gap-3">
              <button type="button" onClick={() => dialog.current?.close()} className="rounded border border-gray-400 px-4 py-2">
                Cancel
              </button>
              <button type="submit" disabled={sending}
                className="rounded-[var(--site-radius)] bg-brand-1f5f68 px-5 py-2 font-semibold text-white hover:bg-brand-15383f disabled:opacity-60">
                {sending ? "Sending…" : "Send"}
              </button>
            </div>
          </fetcher.Form>
        )}
        </>}
      </dialog>
    </>
  );
}

/**
 * Tensions between people go to the Incident Report form, which only admins read and which keeps
 * a record. It's in the Members area, so people without a ticket write here instead.
 */
function IncidentNote({ id, isMember, prominent }: { id: string; isMember: boolean; prominent: boolean }) {
  return (
    <p
      id={id}
      className={
        prominent
          ? "rounded-[var(--site-radius)] border-l-4 border-brand-1f5f68 bg-brand-e6f5f6 p-3 text-gray-900"
          : "text-sm opacity-80"
      }
    >
      Is this about a tension or conflict with someone that needs to be addressed?{" "}
      {isMember ? (
        <>
          Please use the{" "}
          <Link
            to="/members/incident"
            onClick={(event) => event.currentTarget.closest("dialog")?.close()}
            className="font-semibold underline"
          >
            Incident Report form
          </Link>{" "}
          instead, so the right people can follow up.
        </>
      ) : (
        <>
          Members can use the Incident Report form in the Members area. Without a ticket, tell us here and we'll
          follow up.
        </>
      )}
    </p>
  );
}
