import { useEffect, useRef } from "react";
import { useFetcher } from "react-router";

import { ConfirmButton } from "~/components/confirm-button";

type Status = "registered" | "waitlisted" | "hosting" | null;

type RsvpResult = { outcome?: string; invite?: boolean; joinLink?: string | null };

/** One fetcher per session, so every RSVP control on a page shows the same progress and result. */
const useRsvpFetcher = (sessionId: string) => useFetcher<RsvpResult>({ key: `rsvp-${sessionId}` });

const primary =
  "rounded-lg bg-brand-15383f px-4 py-2 font-semibold text-warm-f3e6d7 disabled:opacity-60 dark:bg-warm-f3e6d7 dark:text-brand-15383f";
const secondary = "rounded-lg border border-brand-15383f px-4 py-2 font-semibold disabled:opacity-60 dark:border-brand-8cc7d3";

/**
 * One click to RSVP and one to cancel (CAL-5), posting to the session's page and updating in
 * place. Shows the new state straight away while the request runs.
 */
export function RsvpButton({
  sessionId,
  status,
  title,
  full = false,
  waitlistEnabled = true,
  hideRsvp = false,
}: {
  sessionId: string;
  status: Status;
  /** The session's title, so screen readers know which session a button is for. */
  title: string;
  full?: boolean;
  waitlistEnabled?: boolean;
  /** Shows only an RSVP already made, where the page has its RSVP button somewhere else. */
  hideRsvp?: boolean;
}) {
  const fetcher = useRsvpFetcher(sessionId);
  const pending = fetcher.formData?.get("intent");
  const shown: Status | "pending" =
    pending === "rsvp" || pending === "join" ? "pending" : pending === "cancel" ? null : status;
  const refused = fetcher.data?.outcome === "full";

  // Hosts are always going, with no RSVP to make or cancel.
  if (status === "hosting") {
    return (
      <span className="inline-block rounded-full bg-[#CDEBE3] px-3 py-0.5 text-sm font-semibold text-[#0F4A3C]">
        Going · You're hosting
      </span>
    );
  }

  if (shown === "registered" || shown === "waitlisted") {
    return (
      <fetcher.Form method="post" action={`/members/schedule/${sessionId}`} className="flex flex-wrap items-center gap-3">
        <span className={`rounded-full px-3 py-0.5 text-sm font-semibold ${shown === "registered" ? "bg-[#CDEBE3] text-[#0F4A3C]" : "bg-[#F9DCBD] text-[#5A3612]"}`}>
          {shown === "registered" ? "Going" : "Waitlisted"}
        </span>
        {shown === "registered" && fetcher.data?.invite && (
          <span role="status" className="text-sm">A calendar invite is on its way to your email.</span>
        )}
        <ConfirmButton name="intent" value="cancel" message={shown === "registered" ? `Cancel your RSVP to ${title}?` : `Leave the waitlist for ${title}?`} className={secondary} aria-label={`Cancel your RSVP to ${title}`}>
          Cancel
        </ConfirmButton>
      </fetcher.Form>
    );
  }

  if (hideRsvp) return null;

  const label = full ? (waitlistEnabled ? "Join the waitlist" : "Full") : "RSVP";
  return (
    <fetcher.Form method="post" action={`/members/schedule/${sessionId}`} className="flex flex-wrap items-center gap-3">
      <button
        type="submit"
        name="intent"
        value="rsvp"
        disabled={shown === "pending" || (full && !waitlistEnabled)}
        className={primary}
        aria-label={`${label} for ${title}`}
      >
        {shown === "pending" ? "Saving…" : label}
      </button>
      {refused && <span role="alert" className="text-sm font-medium">That session just filled up.</span>}
    </fetcher.Form>
  );
}

/**
 * RSVPs and opens the meeting in a new tab, in one click, for a session about to start. Browsers
 * only allow a new tab during the click itself, so it opens at once and goes to the meeting when
 * the RSVP is saved; where new tabs are blocked, this page goes there instead. The Join link
 * comes back only with a saved RSVP, and records the member as they go through it. Keep the component using this on the page after the RSVP:
 * leaving closes a tab that's still waiting.
 */
export function useRsvpAndJoin(sessionId: string) {
  const fetcher = useRsvpFetcher(sessionId);
  const waiting = useRef<{ tab: Window | null; before: RsvpResult | undefined } | null>(null);

  useEffect(() => {
    const current = waiting.current;
    if (!current || !fetcher.data || fetcher.data === current.before) return;
    waiting.current = null;
    // In full: the waiting tab's blank page has no address of its own to resolve a path against.
    const link = fetcher.data.joinLink && new URL(fetcher.data.joinLink, window.location.href).href;
    if (!link) current.tab?.close();
    else if (current.tab) current.tab.location.replace(link);
    else window.location.assign(link);
  }, [fetcher.data]);

  useEffect(() => () => waiting.current?.tab?.close(), []);

  return {
    busy: fetcher.state !== "idle",
    full: fetcher.data?.outcome === "full",
    join() {
      if (waiting.current) return;
      const tab = window.open("about:blank", "_blank");
      if (tab) {
        // The meeting's site gets no way back to this page.
        tab.opener = null;
        tab.document.title = "Joining…";
        tab.document.body.textContent = "Saving your RSVP, then opening the session…";
      }
      waiting.current = { tab, before: fetcher.data };
      void fetcher.submit({ intent: "join" }, { method: "post", action: `/members/schedule/${sessionId}` });
    },
  };
}
