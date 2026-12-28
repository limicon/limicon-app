import { createContext, useEffect, useId, useRef } from "react";
import { useLocation } from "react-router";

import { MailingListForm } from "~/components/mailing-list-signup";
import { isRegisterLink } from "~/lib/register-link";
import type { RegistrationWording } from "~/lib/registration-wording";

/** Whether this visitor can register now. The public layout sets it; the dock reads it. */
export const CanRegister = createContext(true);

/** How long the mouse rests on a Register button before the box opens, in milliseconds: longer than passing over it takes. */
const HOVER_MS = 350;

const registerLink = (target: EventTarget | null) => {
  const link = target instanceof Element ? target.closest<HTMLAnchorElement>("a[href]") : null;
  return link && isRegisterLink(link.href, location.origin) ? link : null;
};

/**
 * While registration is closed, stands in the way of every Register link on the page, including the
 * buttons admins add: clicking one, or resting the mouse on it, opens a big box in the middle of
 * the screen that says registration hasn't opened yet and offers the mailing list, and nothing
 * dives. The mouse opens it once a page, so closing it is the end of it until a click. The cave
 * answers only a click, since visitors sweep their light over it. app.css → .lc-reg-closed grays
 * the buttons.
 */
export function RegistrationClosed({ wording }: { wording: RegistrationWording }) {
  const box = useRef<HTMLDialogElement>(null);
  /** The Register link that was clicked, which gets the focus back. */
  const from = useRef<HTMLElement | null>(null);
  const titleId = useId();
  const { key } = useLocation();
  useEffect(() => box.current?.close(), [key]);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    /** The link the mouse is on, so moving about inside it doesn't start the wait again. */
    let over: HTMLElement | null = null;
    let shown = false;
    const open = (link: HTMLElement | null) => {
      clearTimeout(timer);
      if (!box.current || box.current.open) return;
      shown = true;
      from.current = link;
      box.current.showModal();
      // The box itself, not its first field, which would bring up a phone's keyboard over it.
      box.current.focus();
    };
    const onOver = (event: PointerEvent) => {
      if (event.pointerType !== "mouse") return;
      const link = registerLink(event.target);
      const hovered = link && !link.matches(".lc-limi") && !link.closest("dialog") ? link : null;
      if (hovered === over) return;
      over = hovered;
      clearTimeout(timer);
      if (hovered && !shown) timer = setTimeout(() => open(null), HOVER_MS);
    };
    // Ahead of the links' own handlers and the layout's dive.
    const onClick = (event: MouseEvent) => {
      const link = registerLink(event.target);
      if (!link) return;
      event.preventDefault();
      event.stopPropagation();
      // One box at a time: the Members message gives way to this one.
      link.closest("dialog")?.close();
      open(link);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || !box.current?.open) return;
      // Only this box closes, not the bottle's message under it.
      event.preventDefault();
      event.stopPropagation();
      box.current.close();
    };
    addEventListener("pointerover", onOver, true);
    addEventListener("click", onClick, true);
    addEventListener("keydown", onKey, true);
    return () => {
      clearTimeout(timer);
      removeEventListener("pointerover", onOver, true);
      removeEventListener("click", onClick, true);
      removeEventListener("keydown", onKey, true);
    };
  }, []);

  return (
    <dialog
      ref={box}
      aria-labelledby={titleId}
      tabIndex={-1}
      data-no-light
      onClose={() => from.current?.focus()}
      // A click on the backdrop lands on the dialog itself: close it.
      onClick={(event) => event.target === event.currentTarget && event.currentTarget.close()}
      className="lc-reg-notice"
    >
      <div className="px-6 pt-14 pb-10 sm:px-14">
        <button type="button" aria-label="Close" onClick={() => box.current?.close()} className="lc-x">×</button>
        <h2 id={titleId}>{wording["closed.title"]}</h2>
        <MailingListForm intro={wording["closed.list"]!} />
      </div>
    </dialog>
  );
}
