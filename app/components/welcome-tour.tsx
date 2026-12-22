import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from "react";

type Stop = {
  title: string;
  text: string;
  /**
   * The part of the page the stop describes, by its `data-tour` name, with fallbacks for looks
   * where it lives elsewhere: the first one on screen gets the spotlight. None leaves the card
   * alone on a dimmed page.
   */
  at?: string[];
};

/**
 * The tour's stops. Keep them in step with the Members area and its `data-tour` names. A member
 * who left partway is brought back by a stop's place in this list.
 */
export const TOUR_STOPS: Stop[] = [
  {
    title: "Welcome to the Members area",
    text: "Here's a quick look around, including a few things that only show up when you need them.",
  },
  {
    title: "Your dashboard",
    text: "Everything new since your last visit: updates, upcoming sessions, new posts, who joined and more. Choose anything to go straight to it, and use Edit dashboard to choose and arrange what shows here. After a session, Help Shape Limicon asks for your thoughts on it at the top.",
    at: ["dashboard"],
  },
  {
    title: "Updates",
    text: "News and announcements from the Organizing Team. You can like and comment on them.",
    at: ["updates", "menu"],
  },
  {
    title: "Schedule",
    text: "See every session, in your time zone, and RSVP with one click. My Schedule shows the ones you've chosen. You can change your time zone in Settings.",
    at: ["schedule", "menu"],
  },
  {
    title: "Host a session",
    text: "Anyone with a ticket can host. You can save a session as a draft until you're ready to publish it to the calendar.",
    at: ["host", "menu"],
  },
  {
    title: "Community Discussions",
    text: "Share posts, comment, and mention other members, and find people who share your interests.",
    at: ["community", "menu"],
  },
  {
    title: "Notifications",
    text: "The bell at the top of every page tells you when someone comments on your post, replies to you or mentions you.",
    at: ["bell"],
  },
  {
    title: "Chats",
    text: "Use the chat icon beside the bell to message another member privately or start a group chat. You can turn private messages off in Settings.",
    at: ["chats"],
  },
  {
    title: "Your profile and settings",
    text: "Choose your picture to view or edit your profile, open Settings, change your experience, take this tour again or sign out.",
    at: ["profile"],
  },
  {
    title: "Change my experience",
    text: "It's in your profile menu too. Switch between Simple, Dreamy and Immersive any time. Everything is in each one; only the look changes.",
    at: ["profile"],
  },
  {
    title: "If something goes wrong",
    text: "Use the Incident Report to tell the Organizing Team if someone was hurt or felt unsafe, or if something went against our Code of Conduct. It's in your profile menu, under your picture.",
    at: ["profile"],
  },
  {
    title: "That's the tour!",
    text: "Next, see who's here: everyone at Limicon.",
  },
];

type Box = { left: number; top: number; width: number; height: number };

/** The first of `names` on screen, scrolled into view if it's in the page but off it. */
function findSpot(names: string[] | undefined): Box | null {
  for (const name of names ?? []) {
    for (const el of document.querySelectorAll<HTMLElement>(`[data-tour="${name}"]`)) {
      let box = el.getBoundingClientRect();
      if (!box.width || !box.height || el.closest("details:not([open])")) continue;
      if (box.bottom < 0 || box.top > window.innerHeight) {
        el.scrollIntoView({ block: "center", behavior: "instant" });
        box = el.getBoundingClientRect();
      }
      // A box taller than the window, such as the dashboard, is lit only where it shows.
      const top = Math.max(box.top, 8);
      const bottom = Math.min(box.bottom, window.innerHeight - 8);
      return { left: box.left, top, width: box.width, height: Math.max(bottom - top, 24) };
    }
  }
  return null;
}

/**
 * The welcome tour. Each stop lights up the part of the page it describes and dims the rest,
 * with its card at the bottom, at the top when the part is low on the page, or beside a tall part. `onStop` hears
 * each move so it can be saved. `onEnd` hears that it's skipped, with Skip the tour or Escape;
 * `onFinish` that the last stop's See who's here was chosen.
 */
export function WelcomeTour({ start = 0, onStop, onEnd, onFinish }: { start?: number; onStop?: (stop: number) => void; onEnd: () => void; onFinish: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const id = useId();
  const last = TOUR_STOPS.length - 1;
  const [at, setAt] = useState(() => Math.min(Math.max(start, 0), last));
  const [spot, setSpot] = useState<Box | null>(null);
  const finishing = useRef(false);
  const stop = TOUR_STOPS[at]!;

  useEffect(() => {
    const el = dialog.current;
    if (el && !el.open) el.showModal();
  }, []);

  const measure = useCallback(() => setSpot(findSpot(TOUR_STOPS[at]!.at)), [at]);
  useLayoutEffect(() => {
    measure();
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, [measure]);

  // Each stop's heading takes the focus, so screen readers read the new stop.
  useEffect(() => heading.current?.focus(), [at]);

  function go(to: number) {
    setAt(to);
    onStop?.(to);
  }

  // A tall part, such as the dashboard, gets the card beside it when there's room; others above or below.
  const tall = spot !== null && spot.height > window.innerHeight * 0.5;
  const side = !tall || !spot ? null : spot.left > window.innerWidth / 2 ? "left" : spot.left + spot.width < window.innerWidth / 2 ? "right" : null;
  const low = spot !== null && side === null && spot.top + spot.height / 2 > window.innerHeight * 0.55;
  const pad = 8;
  return (
    <dialog
      ref={dialog}
      aria-labelledby={`${id}-title`}
      aria-describedby={`${id}-text`}
      onClose={() => (finishing.current ? onFinish() : onEnd())}
      className={`mem-tour${spot ? "" : " mem-tour-bare"}${low ? " mem-tour-top" : ""}${side ? ` mem-tour-${side}` : ""}`}
    >
      {spot && (
        <div
          className="mem-tour-ring"
          aria-hidden="true"
          style={{ left: spot.left - pad, top: spot.top - pad, width: spot.width + pad * 2, height: spot.height + pad * 2 }}
        />
      )}
      <div className="mem-tour-card">
        <p className="mem-tour-step">{at + 1} of {TOUR_STOPS.length}</p>
        <h2 id={`${id}-title`} ref={heading} tabIndex={-1}>{stop.title}</h2>
        <p id={`${id}-text`}>{stop.text}</p>
        <div className="mem-tour-row">
          {at > 0 && <button type="button" onClick={() => go(at - 1)} className="mem-tour-btn">Back</button>}
          {at < last ? (
            <button type="button" onClick={() => go(at + 1)} className="mem-tour-btn mem-tour-gold">Next</button>
          ) : (
            <button
              type="button"
              onClick={() => {
                finishing.current = true;
                dialog.current?.close();
              }}
              className="mem-tour-btn mem-tour-gold"
            >
              See who's here
            </button>
          )}
          {at < last && <button type="button" onClick={() => dialog.current?.close()} className="mem-tour-skip">Skip the tour</button>}
        </div>
      </div>
    </dialog>
  );
}

/**
 * Before the welcome tour, right after choosing an experience: "Dreamy it is!" and whether
 * they'd like the tour. No thanks goes straight to who's here, as the tour's end does.
 */
export function TourAsk({ name, onYes, onNo }: { name: string; onYes: () => void; onNo: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const id = useId();
  const yes = useRef(false);
  useEffect(() => {
    const el = dialog.current;
    if (el && !el.open) el.showModal();
  }, []);
  return (
    <dialog
      ref={dialog}
      aria-labelledby={`${id}-title`}
      aria-describedby={`${id}-text`}
      onClose={() => (yes.current ? onYes() : onNo())}
      className="mem-tour mem-tour-bare mem-tour-center"
    >
      <div className="mem-tour-card">
        <h2 id={`${id}-title`}>{name} it is!</h2>
        <p id={`${id}-text`}>Would you like a quick tour? It takes about a minute, and you can take it again any time from your profile menu.</p>
        <div className="mem-tour-row">
          <button
            type="button"
            autoFocus
            className="mem-tour-btn mem-tour-gold"
            onClick={() => {
              yes.current = true;
              dialog.current?.close();
            }}
          >
            Take the tour
          </button>
          <button type="button" className="mem-tour-btn" onClick={() => dialog.current?.close()}>No thanks, show me who's here</button>
        </div>
      </div>
    </dialog>
  );
}
