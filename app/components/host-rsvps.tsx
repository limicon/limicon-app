import { useRef, useState } from "react";
import { Link } from "react-router";

import { attendanceOpen } from "~/lib/attendance";
import { bccMailto, type Attendee } from "~/lib/rsvps";

const button = "rounded-lg border border-brand-15383f px-4 py-2 font-semibold disabled:opacity-60 dark:border-brand-8cc7d3";

/**
 * A host's Email RSVPs and View RSVPs buttons for one of their sessions. Email RSVPs starts an
 * email in their own email app with everyone going in BCC. Some devices have no email app set up
 * and nothing opens, so it then also offers the addresses to copy. Once the session has
 * started, View RSVPs also lets them tick off who came (docs/feature-sessions.md → Attendance).
 * Admins get View RSVPs alone (`viewOnly`), since only hosts may have the addresses.
 */
export function HostRsvps({ sessionId, title, startsAt, viewOnly = false, className = button }: {
  sessionId: string;
  title: string;
  startsAt: Date | string;
  viewOnly?: boolean;
  /** The buttons' look. */
  className?: string;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [attendees, setAttendees] = useState<Attendee[] | null>(null);
  const [viewerId, setViewerId] = useState<string>();
  const [viewFailed, setViewFailed] = useState(false);
  const [marking, setMarking] = useState(false);
  const [markFailed, setMarkFailed] = useState(false);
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
    setMarkFailed(false);
    setMarking(attendanceOpen({ startsAt }, Date.now()));
    dialog.current?.showModal();
    try {
      const loaded = await load<{ attendees: Attendee[]; viewerId: string }>();
      setAttendees(loaded.attendees);
      setViewerId(loaded.viewerId);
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

  /** Ticks someone off as having come, or unticks them, showing the change before it's saved. */
  async function mark(person: { id: string; name: string }, attended: boolean) {
    setMarkFailed(false);
    const before = attendees?.find((p) => p.id === person.id);
    setAttendees((list) => {
      const rest = list ?? [];
      return rest.some((p) => p.id === person.id)
        ? rest.map((p) => (p.id === person.id ? { ...p, attended, minutesEarly: null } : p))
        : [...rest, { id: person.id, name: person.name, status: null, attended, hasProfile: true, minutesEarly: null }];
    });
    try {
      const body = new FormData();
      body.set("profileId", person.id);
      body.set("attended", attended ? "1" : "0");
      const response = await fetch(`/members/schedule/${sessionId}/rsvps`, { method: "POST", body });
      if (!response.ok) throw new Error(`Attendance: ${response.status}`);
    } catch {
      // Only this person goes back to how they were: others may have been ticked and saved meanwhile.
      setAttendees((list) => list && list.flatMap((p) => (p.id !== person.id ? [p] : before ? [before] : [])));
      setMarkFailed(true);
    }
  }

  const going = attendees?.filter((person) => person.status === "registered") ?? [];
  const walkIns = attendees?.filter((person) => person.status === null) ?? [];
  const came = attendees?.filter((person) => person.attended).length ?? 0;
  const list = (heading: string, people: Attendee[]) => (
    <People heading={heading} people={people} onMark={marking ? mark : undefined} viewerId={viewerId} title={title} />
  );

  return (
    <>
      {!viewOnly && (
        <button type="button" onClick={startEmail} disabled={emailing} className={className} aria-label={`Email RSVPs for ${title}`}>
          Email RSVPs
        </button>
      )}
      <button type="button" onClick={view} aria-haspopup="dialog" className={className} aria-label={`View RSVPs for ${title}`}>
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
            <button type="button" onClick={() => dialog.current?.close()} className="rounded-lg px-2 text-2xl leading-none" aria-label="Close">
              ×
            </button>
          </div>
          {viewFailed ? (
            <p role="alert" className="mt-4">We couldn't get the RSVPs. Please close this and try again.</p>
          ) : attendees === null ? (
            <p role="status" className="mt-4">Loading…</p>
          ) : (
            <>
              {marking && (
                <p className="mt-4 text-sm">
                  Tick who came ({came} so far). People who joined through the app's Join link are ticked already. A recording
                  for participants only opens for the people ticked.
                  {attendees.some((person) => person.attended && person.minutesEarly) && " If someone who joined early isn't in the session, untick them."}
                </p>
              )}
              {markFailed && <p role="alert" className="mt-2 text-sm font-medium">That didn't save. Please try again.</p>}
              {attendees.length === 0 && <p className="mt-4">No one has RSVPed yet.</p>}
              {going.length > 0 && list(`Going (${going.length})`, going)}
              {walkIns.length > 0 && list(`Came without an RSVP (${walkIns.length})`, walkIns)}
              {marking && <AddSomeone sessionId={sessionId} known={attendees} viewerId={viewerId} onAdd={(person) => mark(person, true)} />}
            </>
          )}
        </div>
      </dialog>
    </>
  );
}

function People({ heading, people, onMark, viewerId, title }: {
  heading: string;
  people: Attendee[];
  /** Set once the session has started, when hosts can tick off who came. */
  onMark?: (person: Attendee, attended: boolean) => void;
  /** Nobody marks themselves, so the viewer's own name has no checkbox. */
  viewerId?: string;
  title: string;
}) {
  return (
    <section className="mt-4">
      <h3 className="font-semibold">{heading}</h3>
      <ul className="mt-2 grid gap-2">
        {people.map((person) => (
          <li key={person.id} className="flex items-center gap-2">
            {onMark && person.id !== viewerId && (
              <input
                type="checkbox"
                checked={person.attended}
                onChange={(event) => onMark(person, event.target.checked)}
                aria-label={`${person.name} came to ${title}`}
                className="size-4"
              />
            )}
            {person.hasProfile ? (
              <Link to={`/members/people/${person.id}`} className="underline">{person.name}</Link>
            ) : (
              person.name
            )}
            {onMark && person.attended && person.minutesEarly && (
              <span className="text-sm opacity-80">
                Joined {person.minutesEarly} {person.minutesEarly === 1 ? "minute" : "minutes"} early
              </span>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

/**
 * Finds a member who came without an RSVP, such as someone a friend brought or who had the
 * meeting's address from elsewhere, to tick them off too. Uses the co-host search, which lists
 * the edition's members.
 */
function AddSomeone({ sessionId, known, viewerId, onAdd }: { sessionId: string; known: Attendee[]; viewerId?: string; onAdd: (person: { id: string; name: string }) => void }) {
  const [query, setQuery] = useState("");
  const [found, setFound] = useState<{ id: string; name: string; hint: string }[]>([]);
  const latest = useRef("");
  const inputId = `add-attendee-${sessionId}`;

  async function search(value: string) {
    setQuery(value);
    latest.current = value;
    if (!value.trim()) return setFound([]);
    try {
      const response = await fetch(`/members/host/people?q=${encodeURIComponent(value)}`, { headers: { Accept: "application/json" } });
      if (!response.ok) return;
      const { people } = (await response.json()) as { people: { id: string; name: string; hint: string }[] };
      if (latest.current === value) setFound(people.filter((person) => person.id !== viewerId));
    } catch {
      // Searching again is the way to retry.
    }
  }

  const ticked = new Set(known.filter((person) => person.attended).map((person) => person.id));
  return (
    <section className="mt-6">
      <label htmlFor={inputId} className="font-semibold">Add someone who came</label>
      <input
        id={inputId}
        type="search"
        value={query}
        onChange={(event) => void search(event.target.value)}
        placeholder="Search by name or email"
        autoComplete="off"
        className="mt-2 w-full rounded-lg border border-brand-c9dadc px-3 py-2 dark:border-brand-24363b dark:bg-brand-12201f"
      />
      {found.length > 0 && (
        <ul className="mt-2 grid gap-1">
          {found.map((person) => (
            <li key={person.id} className="flex items-center justify-between gap-2">
              <span>
                {person.name} <span className="text-sm opacity-80">{person.hint}</span>
              </span>
              {ticked.has(person.id) ? (
                <span className="text-sm">✓ Came</span>
              ) : (
                <button type="button" className="rounded-lg border border-brand-15383f px-2 py-1 text-sm font-semibold dark:border-brand-8cc7d3" onClick={() => onAdd(person)}>
                  Add
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
