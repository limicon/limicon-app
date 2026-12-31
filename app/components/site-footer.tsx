import { useEffect, useId, useRef, useState } from "react";
import { Form, Link, useFetcher, useLocation } from "react-router";

import { HumanCheck } from "~/components/human-check";
import { AddedFormProvider, AddedQuestions, AddedSections } from "~/components/added-questions";
import { openShare } from "~/components/share-limicon";
import { CHECK_MEMBER, CONCERN_SUBJECT, CONTACT_LIMITS, CONTACT_SUBJECTS, HONEYPOT_FIELD, INCIDENT_ASKED_FIELD, TEAM_EMAIL, type ContactErrors } from "~/lib/contact";
import type { FormAdditions } from "~/lib/form-builder";
import type { Wording } from "~/lib/form-wording";
import { INCIDENT_SIGN_IN } from "~/lib/sign-in-return";
import { policyPath } from "~/lib/site-documents";

type ContactForm = { wording: Wording; additions: FormAdditions };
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
          <ContactButton {...contact} />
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

type ContactResult = { sent: true } | { askIncident: boolean } | { errors: ContactErrors & Record<string, string> } | { error: string };

/** Opens the Contact the Organizing Team pop-up from anywhere on a public page, such as the FAQ. */
export const CONTACT_EVENT = "lc-contact";

/**
 * Contact the Organizing Team: a letter written on the bottle messages' paper (app.css →
 * .lc-letter), emailed to team@. Without JavaScript the button can't open it, so the email address
 * below still works. /contact (limicon.org's old contact page) lands on the home page with it open.
 */
function ContactButton({ wording: w, additions }: ContactForm) {
  const dialog = useRef<HTMLDialogElement>(null);
  const form = useRef<HTMLFormElement>(null);
  const ask = useRef<HTMLDialogElement>(null);
  const send = useRef<HTMLButtonElement>(null);
  const fetcher = useFetcher<ContactResult>();
  const member = useFetcher<ContactResult>();
  const location = useLocation();
  const [subject, setSubject] = useState("");
  const [sentShown, setSentShown] = useState(false);
  // They've said whether they'd rather submit an Incident Report, so Send sends.
  const [asked, setAsked] = useState(false);
  // The form is on the page only while the pop-up is open, so its fields never stand beside the
  // page's own, such as sign-in's Email box.
  const [isOpen, setIsOpen] = useState(false);
  const ids = { title: useId(), name: useId(), email: useId(), subject: useId(), message: useId(), ask: useId() };

  const result = fetcher.data;
  const errors: ContactErrors & Record<string, string> = result && "errors" in result ? result.errors : {};
  const asksMore = Object.keys(additions.slots).length > 0;
  const failed = result && "error" in result ? result.error : null;
  const sending = fetcher.state !== "idle";

  function open() {
    setSentShown(false);
    setIsOpen(true);
    if (!dialog.current?.open) dialog.current?.showModal();
  }

  useEffect(() => {
    if (location.hash === "#contact") open();
  }, [location.hash]);

  useEffect(() => {
    addEventListener(CONTACT_EVENT, open);
    return () => removeEventListener(CONTACT_EVENT, open);
  }, []);

  useEffect(() => {
    if (fetcher.state === "idle" && result && "sent" in result) {
      form.current?.reset();
      setSubject("");
      setSentShown(true);
      setAsked(false);
    }
    if (fetcher.state === "idle" && result && "askIncident" in result) askAboutIncident();
    // Send stays in view while the letter scrolls, so the line to fix may be out of sight.
    if (fetcher.state === "idle" && result && "errors" in result) {
      form.current?.querySelector<HTMLElement>('[aria-invalid="true"], fieldset[aria-describedby$="-error"] input')?.focus();
    }
  }, [fetcher.state, result]);

  // A tension is asked about before they write the letter, so they don't write it
  // twice. Send checks again, in case this answer hasn't come back.
  function checkMember(chosen: string) {
    if (chosen !== CONCERN_SUBJECT || asked) return;
    void member.submit({ intent: CHECK_MEMBER }, { method: "post", action: "/contact" });
  }

  function askAboutIncident() {
    if (ask.current && !ask.current.open) ask.current.showModal();
  }

  useEffect(() => {
    const found = member.data && "askIncident" in member.data && member.data.askIncident;
    // They may have answered, or picked another subject, while it was checking.
    if (member.state === "idle" && found && !asked && subject === CONCERN_SUBJECT) askAboutIncident();
  }, [member.state, member.data]);

  const close = () => dialog.current?.close();
  const heading = (
    <>
      <p className="lc-eyebrow">{w.eyebrow}</p>
      <h2 id={ids.title}>{w.title}</h2>
    </>
  );
  const errorText = (id: string, text?: string) => (text ? <p id={id} className="lc-letter-error">{text}</p> : null);

  return (
    <>
      <div>
        <button type="button" aria-haspopup="dialog" onClick={open} className="lc-btn lc-btn-gold mt-2">
          {w.title}
        </button>
      </div>
      <dialog
        ref={dialog}
        aria-labelledby={ids.title}
        className="lc-contact"
        onClose={(event) => {
          // React passes the question's own closing up to here too.
          if (event.target !== event.currentTarget) return;
          setIsOpen(false);
          setAsked(false);
        }}
        onClick={(event) => {
          // A click on the veil around the paper lands on the dialog itself: close it.
          if (event.target === event.currentTarget) close();
        }}
      >
        {isOpen && (
          <div className="lc-sheet" onClick={(event) => event.target === event.currentTarget && close()}>
            <button type="button" className="lc-x lc-x-paper" aria-label="Put the letter away" onClick={close}>×</button>
            <div className="lc-words lc-letter">
              {sentShown ? (
                <>
                  {heading}
                  <p role="status" className="whitespace-pre-line">{w.sent}</p>
                  <div className="lc-row">
                    <button type="button" onClick={close} className="lc-btn lc-btn-gold">Close</button>
                  </div>
                </>
              ) : (
                <fetcher.Form ref={form} method="post" action="/contact" noValidate className="lc-letter-form">
                  {/* The letter scrolls when it's longer than the paper; Send stays in view below it. */}
                  <div className="lc-letter-scroll">
                  {heading}
                  <div className="lc-letter-line">
                    <label htmlFor={ids.name}>{w.name}</label>
                    <input id={ids.name} name="name" required autoComplete="name" maxLength={CONTACT_LIMITS.name} placeholder={w["name.hint"]}
                      aria-invalid={!!errors.name} aria-describedby={errors.name ? `${ids.name}-error` : undefined} />
                  </div>
                  {errorText(`${ids.name}-error`, errors.name)}
                  <div className="lc-letter-line">
                    <label htmlFor={ids.email}>{w.email}</label>
                    <input id={ids.email} name="email" type="email" required autoComplete="email" placeholder={w["email.hint"]}
                      aria-invalid={!!errors.email} aria-describedby={errors.email ? `${ids.email}-error` : undefined} />
                  </div>
                  {errorText(`${ids.email}-error`, errors.email)}
                  <div className="lc-letter-line">
                    <label htmlFor={ids.subject}>{w.subject}</label>
                    <select id={ids.subject} name="subject" required value={subject} onChange={(e) => {
                        setSubject(e.target.value);
                        checkMember(e.target.value);
                      }}
                      aria-invalid={!!errors.subject}
                      aria-describedby={errors.subject ? `${ids.subject}-error` : undefined}>
                      <option value="" disabled>{w["subject.hint"]}</option>
                      {CONTACT_SUBJECTS.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
                    </select>
                  </div>
                  {errorText(`${ids.subject}-error`, errors.subject)}

                  <label htmlFor={ids.message} className="lc-letter-dear">{w.message}</label>
                  <textarea id={ids.message} name="message" required rows={4} maxLength={CONTACT_LIMITS.message}
                    aria-invalid={!!errors.message} aria-describedby={errors.message ? `${ids.message}-error` : undefined} />
                  {errorText(`${ids.message}-error`, errors.message)}

                  {asksMore && (
                    <div className="lc-letter-added">
                      <AddedFormProvider formId="contact" additions={additions} errors={errors} cards={false}>
                        <AddedQuestions slot="letter" />
                        <AddedSections slot="letter" />
                      </AddedFormProvider>
                    </div>
                  )}

                  {/* Only bots fill this in: it's off screen and skipped by keyboard and screen readers. */}
                  <div aria-hidden="true" className="absolute -left-[9999px] h-px w-px overflow-hidden">
                    <label>Website <input name={HONEYPOT_FIELD} tabIndex={-1} autoComplete="off" /></label>
                  </div>

                  {asked && <input type="hidden" name={INCIDENT_ASKED_FIELD} value="1" />}

                  <p className="lc-letter-small">
                    {asksMore ? "Every line down to your letter is needed, and so is anything marked *." : "Every line is needed."} Or email us at <a href={`mailto:${TEAM_EMAIL}`}>{TEAM_EMAIL}</a>.
                  </p>
                  </div>

                  <HumanCheck action="contact" theme="light" spent={failed && result} />
                  {failed && <p role="alert" className="lc-letter-error">{failed}</p>}

                  <div className="lc-row">
                    <button ref={send} type="submit" disabled={sending} className="lc-btn lc-btn-gold">
                      {sending ? "Sending…" : "Send"}
                    </button>
                    <button type="button" onClick={close} className="lc-btn lc-btn-ghost">Cancel</button>
                  </div>
                </fetcher.Form>
              )}
            </div>
          </div>
        )}
        {/* Asked over the letter, which keeps everything written in it. Escape answers No. */}
        {isOpen && (
          <dialog
            ref={ask}
            aria-labelledby={ids.ask}
            className="lc-ask"
            onKeyDown={(event) => {
              // Browsers can close both pop-ups on one Escape, losing the letter, when the second
              // opened without a click of its own.
              if (event.key !== "Escape") return;
              event.preventDefault();
              ask.current?.close();
            }}
            onClose={() => {
              setAsked(true);
              // On to what's left: the letter, or sending it.
              const letter = form.current?.querySelector("textarea");
              (letter && !letter.value ? letter : send.current)?.focus();
            }}
          >
            <h2 id={ids.ask}>Would you like to submit an Incident Report instead?</h2>
            <p>
              It's the Members area's form for a tension or conflict that needs to be addressed, so the right people can
              follow up. You'll need a Limicon ticket to open it. If not, you can carry on with your letter.
            </p>
            <div className="lc-row">
              <Link
                to={INCIDENT_SIGN_IN}
                className="lc-btn lc-btn-gold"
                onClick={() => {
                  ask.current?.close();
                  close();
                }}
              >
                Yes, open the form
              </Link>
              <button type="button" className="lc-btn lc-btn-ghost" onClick={() => ask.current?.close()}>No, back to my letter</button>
            </div>
          </dialog>
        )}
      </dialog>
    </>
  );
}
