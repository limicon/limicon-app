import { createContext, useEffect, useId, useRef, useState } from "react";
import { useLocation } from "react-router";

import { MailingListForm } from "~/components/mailing-list-signup";
import { isRegisterLink } from "~/lib/register-link";

/** Whether this visitor can register now. The public layout sets it; the dock reads it. */
export const CanRegister = createContext(true);

/** How long the mouse rests on a Register button before the pop-up shows, and how long it has to cross over to it, in milliseconds. */
const HOVER_MS = 120;
const LEAVE_MS = 350;

type Shown = {
  /** The Register link it's about, which gets the focus back. */
  link: HTMLElement;
  /** Clicked open: it stays until it's closed. One the mouse opened goes when the mouse does. */
  kept: boolean;
  place: React.CSSProperties;
};

/** Beside the link: under it in the top half of the screen, over it in the bottom half, and never off the sides. */
function placeBy(link: HTMLElement): React.CSSProperties {
  const box = link.getBoundingClientRect();
  const width = Math.min(352, innerWidth - 24);
  const left = Math.max(12, Math.min(innerWidth - width - 12, box.left + box.width / 2 - width / 2));
  const edge = (y: number) => Math.max(12, Math.min(innerHeight - 240, y));
  return box.top + box.height / 2 < innerHeight / 2
    ? { width, left, top: edge(box.bottom + 8) }
    : { width, left, bottom: edge(innerHeight - box.top + 8) };
}

const registerLink = (target: EventTarget | null) => {
  const link = target instanceof Element ? target.closest<HTMLAnchorElement>("a[href]") : null;
  return link && isRegisterLink(link.href, location.origin) ? link : null;
};

/**
 * While registration is closed, stands in the way of every Register link on the page, including the
 * buttons admins add: pointing at one or clicking it says registration has not yet opened and
 * offers the mailing list, and nothing dives. The cave answers only a click, since visitors sweep
 * their light over it. app.css → .lc-reg-closed grays the buttons.
 */
export function RegistrationClosed() {
  const [shown, setShown] = useState<Shown | null>(null);
  const card = useRef<HTMLElement>(null);
  const shownRef = useRef(shown);
  shownRef.current = shown;
  const titleId = useId();
  const { key } = useLocation();
  useEffect(() => setShown(null), [key]);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    /** The link the mouse is on, so moving about inside it doesn't start the wait again. */
    let over: HTMLElement | null = null;
    const inCard = (target: EventTarget | null) => !!card.current?.contains(target as Node);

    const onOver = (event: PointerEvent) => {
      if (event.pointerType !== "mouse") return;
      const link = registerLink(event.target);
      const hovered = link && !link.matches(".lc-limi") && !link.closest("dialog") ? link : null;
      if (hovered && hovered === over) return;
      over = hovered;
      clearTimeout(timer);
      if (shownRef.current?.kept || inCard(event.target)) return;
      if (hovered) {
        if (shownRef.current?.link !== hovered) timer = setTimeout(() => setShown({ link: hovered, kept: false, place: placeBy(hovered) }), HOVER_MS);
      } else if (shownRef.current) {
        // Someone typing their email keeps it, wherever the mouse goes.
        timer = setTimeout(() => !inCard(document.activeElement) && setShown(null), LEAVE_MS);
      }
    };
    // Ahead of the links' own handlers and the layout's dive.
    const onClick = (event: MouseEvent) => {
      const link = registerLink(event.target);
      if (!link) return;
      event.preventDefault();
      event.stopPropagation();
      clearTimeout(timer);
      // An open dialog, such as the Members message, would lie over the pop-up.
      const place = placeBy(link);
      link.closest("dialog")?.close();
      setShown({ link, kept: true, place });
    };
    const onDown = (event: PointerEvent) => {
      if (shownRef.current && !inCard(event.target) && !registerLink(event.target)) setShown(null);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || !shownRef.current) return;
      // Only the pop-up closes, not the bottle's message under it.
      event.stopPropagation();
      if (inCard(document.activeElement)) shownRef.current.link.focus();
      setShown(null);
    };
    addEventListener("pointerover", onOver, true);
    addEventListener("click", onClick, true);
    addEventListener("pointerdown", onDown, true);
    addEventListener("keydown", onKey, true);
    return () => {
      clearTimeout(timer);
      removeEventListener("pointerover", onOver, true);
      removeEventListener("click", onClick, true);
      removeEventListener("pointerdown", onDown, true);
      removeEventListener("keydown", onKey, true);
    };
  }, []);

  // A click moves on into the pop-up, so keyboards and screen readers get there too.
  useEffect(() => {
    if (shown?.kept) card.current?.focus();
  }, [shown]);

  if (!shown) return null;
  return (
    <section
      ref={card}
      role="dialog"
      aria-labelledby={titleId}
      tabIndex={-1}
      data-no-light
      style={shown.place}
      className="fixed z-[80] rounded-lg border border-white/25 bg-[rgba(8,10,24,0.94)] p-4 text-sm text-white shadow-xl outline-none backdrop-blur-sm"
    >
      <div className="flex items-start justify-between gap-3">
        <h2 id={titleId} className="text-base font-semibold">Registration has not yet opened</h2>
        <button
          type="button"
          aria-label="Close"
          onClick={() => {
            shown.link.focus();
            setShown(null);
          }}
          className="-mt-1 -mr-1 rounded-lg px-1.5 text-xl leading-none opacity-80 hover:opacity-100"
        >
          ×
        </button>
      </div>
      <MailingListForm intro="Join our mailing list to stay informed." />
    </section>
  );
}
