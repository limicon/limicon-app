import { useRef, useState } from "react";
import { Link } from "react-router";

import { bccMailto, type Attendee } from "~/lib/rsvps";

const button = "rounded border border-brand-15383f px-4 py-2 font-semibold disabled:opacity-60 dark:border-brand-8cc7d3";

/**
 * A host's Email RSVPs and View RSVPs buttons for one of their sessions. Email RSVPs starts an
 * email in their own email app with everyone going in BCC. Some devices have no email app set up
 * and nothing opens, so it then also offers the addresses to copy.
 */
export function HostRsvps({ sessionId, title }: { sessionId: string; title: string }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [attendees, setAttendees] = useState<Attendee[] | null>(null);
  const [viewFailed, setViewFailed] = useState(false);
  const [emailing, setEmailing] = useState(false);
  const [email, setEmail] = useState<{ message: string; emails: string[] } | null>(null);
  const [copied, setCopied] = useState(false);
  const headingId = `rsvps-${sessionId}`;

  async function load<T>(query = ""): Promise<T> {
    const response = await fetch(`/members/schedule/${sessionId}/rsvps${query}`, { headers: { Accept: "application/json" } });
    if (!response.ok) throw new Error(`RSVPs: ${response.status}`);
    return (await response.json()) as T;
  }

  async function view() {
    setAttendees(null);
    setViewFailed(false);
    dialog.current?.showModal();
    try {
      setAttendees((await load<{ attendees: Attendee[] }>()).attendees);
    } catch {
      setViewFailed(true);
    }
  }

  async function startEmail() {
    setEmailing(true);
    setEmail(null);
    setCopied(false);
    try {
      const { emails } = await load<{ emails: string[] }>("?emails=1");
      const href = bccMailto(emails, title);
      if (emails.length === 0) setEmail({ message: "No one is going yet, so there's no one to email.", emails });
      else if (href) {
        setEmail({ message: "If your email app didn't open, copy the addresses and paste them into BCC.", emails });
        window.location.href = href;
      } else setEmail({ message: "There are too many addresses to fill in for you. Copy them, then paste them into BCC in a new email.", emails });
    } catch {
      setEmail({ message: "We couldn't get the addresses. Please try again.", emails: [] });
    } finally {
      setEmailing(false);
    }
  }

  const going = attendees?.filter((person) => person.status === "registered") ?? [];
  const waitlisted = attendees?.filter((person) => person.status === "waitlisted") ?? [];

  return (
    <>
      <button type="button" onClick={startEmail} disabled={emailing} className={button} aria-label={`Email RSVPs for ${title}`}>
        Email RSVPs
      </button>
      <button type="button" onClick={view} aria-haspopup="dialog" className={button} aria-label={`View RSVPs for ${title}`}>
        View RSVPs
      </button>
      {email && (
        <div role="status" className="max-w-56 text-sm">
          <p>{email.message}</p>
          {email.emails.length > 0 && (
            <button
              type="button"
              className="mt-1 font-semibold underline"
              onClick={() => navigator.clipboard.writeText(email.emails.join(", ")).then(() => setCopied(true), () => {})}
            >
              {copied ? "✓ Copied" : "Copy addresses"}
            </button>
          )}
        </div>
      )}
      <dialog
        ref={dialog}
        aria-labelledby={headingId}
        onClick={(event) => { if (event.target === dialog.current) dialog.current.close(); }}
        className="m-auto max-h-[80vh] w-[min(28rem,calc(100%-2rem))] rounded-lg bg-white p-0 text-left text-brand-15383f backdrop:bg-black/50 dark:bg-brand-0f1c1e dark:text-brand-e4ecec"
      >
        <div className="p-6">
          <div className="flex items-start justify-between gap-4">
            <h2 id={headingId} className="text-xl font-semibold break-words">RSVPs for {title}</h2>
            <button type="button" onClick={() => dialog.current?.close()} className="rounded px-2 text-2xl leading-none" aria-label="Close">
              ×
            </button>
          </div>
          {viewFailed ? (
            <p role="alert" className="mt-4">We couldn't get the RSVPs. Please close this and try again.</p>
          ) : attendees === null ? (
            <p role="status" className="mt-4">Loading…</p>
          ) : attendees.length === 0 ? (
            <p className="mt-4">No one has RSVPed yet.</p>
          ) : (
            <>
              <People heading={`Going (${going.length})`} people={going} />
              {waitlisted.length > 0 && <People heading={`Waitlist (${waitlisted.length})`} people={waitlisted} />}
            </>
          )}
        </div>
      </dialog>
    </>
  );
}

function People({ heading, people }: { heading: string; people: Attendee[] }) {
  return (
    <section className="mt-4">
      <h3 className="font-semibold">{heading}</h3>
      <ul className="mt-2 grid gap-2">
        {people.map((person) => (
          <li key={person.id}>
            {person.hasProfile ? (
              <Link to={`/members/people/${person.id}`} className="underline">{person.name}</Link>
            ) : (
              person.name
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
