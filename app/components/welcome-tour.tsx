import { useEffect, useId, useRef, useState } from "react";

import { primaryButton, secondaryButton } from "~/components/admin-ui";
import { Icon } from "~/components/profile-ui";
import { UnseenCount } from "~/components/unseen-count";
import type { IconName } from "~/lib/icons";

/** A header icon with a number on it, as it looks once there's something new. */
function IconWithCount({ name, count }: { name: IconName; count: number }) {
  return (
    <span className="relative grid size-10 place-items-center">
      <Icon name={name} className="size-6" />
      <span className="absolute -top-0.5 -right-0.5 min-w-5 rounded-full bg-[#B3261E] px-1 text-center text-xs leading-5 font-bold text-white">{count}</span>
    </span>
  );
}

const pill = "rounded-full px-3 py-0.5 text-sm font-semibold";

type Stop = {
  title: string;
  text: string;
  /** Set when it only shows once it's relevant, so members know not to look for it yet. */
  later?: string;
  /** What it looks like. It only illustrates the text, so screen readers skip it. */
  picture?: React.ReactNode;
};

/**
 * The tour's stops, parts that stay hidden until they're needed included. Keep them in step with
 * the Members area. A member who left partway is brought back by a stop's place in this list.
 */
export const TOUR_STOPS: Stop[] = [
  {
    title: "Welcome to the Members area",
    text: "Here's a quick look around, including a few things that only show up when you need them. The menu takes you to each part, and Home has a box for each one too.",
  },
  {
    title: "Updates",
    text: "News and announcements from the Organizing Team. You can like and comment on them.",
    later: "When there's a new post, a red label shows beside Updates in the menu and on Home. Opening Updates clears it.",
    picture: <span className="font-semibold">Updates<UnseenCount count={2} /></span>,
  },
  {
    title: "Schedule",
    text: "See every session, in your time zone, and RSVP with one click. My Schedule shows the ones you've chosen. You can change your time zone in Settings.",
    later: "Once you have a place, the session's page shows how to join, including the meeting link if there is one. If a session with a waitlist is full, you can join the waitlist, and you'll get a place if one opens up.",
    picture: (
      <>
        <span className={`${pill} bg-[#CDEBE3] text-[#0F4A3C]`}>Going</span>
        <span className={`${pill} bg-[#F9DCBD] text-[#5A3612]`}>Waitlisted</span>
      </>
    ),
  },
  {
    title: "Host a session",
    text: "Anyone with a ticket can host. You'll read and accept the host guidelines first. You can save a session as a draft until you're ready to publish it to the calendar.",
    later: "Once you've saved a draft, find it under Hosting on the Schedule page. Published sessions are there too, where you can see who's coming and email them.",
  },
  {
    title: "Community",
    text: "Share posts, comment, and mention other members. Choose View all members to find people and read their profiles.",
  },
  {
    title: "Notifications",
    text: "The bell at the top of every page tells you when someone comments on your post, replies to you or mentions you.",
    later: "A red number shows how many are new. Each one keeps a red dot until you open it or mark them all as read.",
    picture: <IconWithCount name="bell" count={3} />,
  },
  {
    title: "Chats",
    text: "Use the chat icon beside the bell to message another member privately or start a group chat. You can turn private messages off in Settings.",
    later: "A red number shows how many messages you haven't read.",
    picture: <IconWithCount name="message" count={1} />,
  },
  {
    title: "Your profile and settings",
    text: "Choose your picture at the top of any page to view or edit your profile, or to open Settings. If you haven't added a picture, you'll see your initials instead.",
  },
  {
    title: "Forms after sessions",
    text: "After sessions, you can tell us how they went and share what you took away.",
    later: "A Session Host Feedback box appears on Home after a session you hosted ends. A Session Harvest box appears after a session you can share about ends. A red label shows how many forms you have left.",
    picture: <span className="font-semibold">Session Harvest<UnseenCount count={1} noun={["Form", "Forms"]} /></span>,
  },
  {
    title: "If something goes wrong",
    text: "The Incident Report box on Home is always there. Use it to tell the Organizing Team if someone was hurt or felt unsafe, or if something went against our Code of Conduct.",
  },
  {
    title: "That's the tour!",
    text: "To see it again, choose Take the tour at the top of Home. Enjoy Limicon!",
  },
];

/**
 * The welcome tour, in a pop-up. `onStop` hears each move so it can be saved. `onEnd` hears that
 * it's finished or skipped; Escape skips it too, since members can take it again from Home.
 */
export function WelcomeTour({ start = 0, onStop, onEnd }: { start?: number; onStop?: (stop: number) => void; onEnd: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const id = useId();
  const last = TOUR_STOPS.length - 1;
  const [at, setAt] = useState(() => Math.min(Math.max(start, 0), last));
  const stop = TOUR_STOPS[at]!;

  useEffect(() => {
    const el = dialog.current;
    if (el && !el.open) el.showModal();
  }, []);

  // Each stop's heading takes the focus, so screen readers read the new stop.
  useEffect(() => heading.current?.focus(), [at]);

  function go(to: number) {
    setAt(to);
    onStop?.(to);
  }

  return (
    <dialog
      ref={dialog}
      aria-labelledby={`${id}-title`}
      aria-describedby={`${id}-text`}
      onClose={onEnd}
      className="m-auto max-h-[calc(100%-2rem)] w-[min(32rem,calc(100%-2rem))] overflow-y-auto rounded-lg p-6 text-brand-15383f backdrop:bg-black/50 dark:bg-brand-12201f dark:text-brand-e3eef0"
    >
      <div className="flex items-center justify-between gap-3">
        <p className="text-sm opacity-80">{at + 1} of {TOUR_STOPS.length}</p>
        {at < last && (
          <button type="button" onClick={() => dialog.current?.close()} className="text-sm font-semibold underline">Skip the tour</button>
        )}
      </div>
      <h2 id={`${id}-title`} ref={heading} tabIndex={-1} className="mt-3 text-2xl font-semibold outline-none">{stop.title}</h2>
      <div id={`${id}-text`} className="mt-3 grid gap-4 sm:min-h-56 sm:content-start">
        <p>{stop.text}</p>
        {stop.later && (
          <div className="rounded-lg border border-brand-c9dadc bg-brand-f4f7f7 p-4 dark:border-brand-24363b dark:bg-brand-0b1417">
            <p className="text-sm font-semibold">Shows up later</p>
            {stop.picture && <div aria-hidden="true" className="mt-2 flex flex-wrap items-center gap-2">{stop.picture}</div>}
            <p className="mt-2">{stop.later}</p>
          </div>
        )}
      </div>
      <div className="mt-6 flex items-center justify-between gap-3">
        {at > 0 ? <button type="button" onClick={() => go(at - 1)} className={secondaryButton}>Back</button> : <span />}
        {at < last ? (
          <button type="button" onClick={() => go(at + 1)} className={primaryButton}>Next</button>
        ) : (
          <button type="button" onClick={() => dialog.current?.close()} className={primaryButton}>Finish</button>
        )}
      </div>
    </dialog>
  );
}
