import { useEffect, useRef, useState } from "react";
import { useFetcher } from "react-router";

import { fullTimeRange } from "~/lib/format-time";
import { chosenWindow, noticeKey, overlapQuery, type OverlapAnswer, type OverlappingSession } from "~/lib/session-overlap";

/** What hosts have been told since the page loaded, so saving a draft doesn't tell them again. */
const told = new Set<string>();

/** A pause after the last change, so typing a date or time doesn't ask about half of one. */
const SETTLE_MS = 500;

/**
 * Watches the time chosen on the Host a Session form and, when a published session is already on
 * the calendar then, says so in a pop-up. OK, the X and Escape all just close it: hosts may keep
 * the time. A draft is checked as soon as it opens, since a session may have been published at its
 * time in the meantime; a session on the calendar only once its time changes.
 */
export function OverlapAlert({ date, start, lengthMinutes, timeZone, sessionId, published }: {
  date: string;
  start: string;
  lengthMinutes: string;
  timeZone: string;
  /** The session being edited, which doesn't overlap itself. */
  sessionId: string | null;
  published: boolean;
}) {
  const { load, data } = useFetcher<OverlapAnswer>();
  const [notice, setNotice] = useState<OverlappingSession[] | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const time = { date, start, lengthMinutes, timeZone };
  const query = overlapQuery(time, sessionId);
  const [opening] = useState(query);
  const first = useRef(true);

  useEffect(() => {
    const now = first.current;
    first.current = false;
    if (!query || (published && query === opening)) return;
    const timer = setTimeout(() => void load(`/members/host/overlaps?${query}`), now ? 0 : SETTLE_MS);
    return () => clearTimeout(timer);
  }, [query, published, opening, load]);

  useEffect(() => {
    if (!data || data.key !== query || data.sessions.length === 0) return;
    const key = noticeKey(chosenWindow(time)!.startsAt, data.sessions);
    if (told.has(key)) return;
    told.add(key);
    setNotice(data.sessions);
    // `query` holds everything in `time`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, query]);

  useEffect(() => {
    if (notice && !dialog.current?.open) dialog.current?.showModal();
  }, [notice]);

  const close = () => dialog.current?.close();
  const one = notice?.length === 1;
  return (
    <dialog
      ref={dialog}
      aria-labelledby="overlap-title"
      aria-describedby="overlap-body"
      className="m-auto w-[min(30rem,calc(100%-2rem))] rounded-lg p-6 backdrop:bg-black/50 dark:bg-brand-12201f dark:text-brand-e3eef0"
      onClose={() => setNotice(null)}
    >
      {notice && (
        <>
          <div className="flex items-start justify-between gap-4">
            <h2 id="overlap-title" className="text-lg font-semibold">
              {one ? "Another session is at this time" : "Other sessions are at this time"}
            </h2>
            <button type="button" onClick={close} aria-label="Close" className="-mt-1 -mr-2 grid size-9 shrink-0 place-items-center rounded-lg text-2xl leading-none hover:bg-black/5 dark:hover:bg-white/10">
              ×
            </button>
          </div>
          <div id="overlap-body">
            <p className="mt-2">The time you chose overlaps {one ? "a session" : "sessions"} already on the calendar:</p>
            <ul className="mt-3 grid gap-2">
              {notice.map((session) => (
                <li key={session.id} className="rounded-lg border border-brand-c9dadc px-3 py-2 dark:border-brand-24363b">
                  <span className="block font-semibold">{session.title}</span>
                  <span className="block text-sm">{fullTimeRange(new Date(session.startsAt), new Date(session.endsAt), timeZone)}</span>
                </li>
              ))}
            </ul>
            <p className="mt-3">You can continue with this time, or choose another time.</p>
          </div>
          <div className="mt-5">
            <button type="button" autoFocus onClick={close} className="rounded-lg bg-brand-15383f px-6 py-2.5 font-semibold text-warm-f3e6d7 dark:bg-warm-f3e6d7 dark:text-brand-15383f">
              OK
            </button>
          </div>
        </>
      )}
    </dialog>
  );
}
