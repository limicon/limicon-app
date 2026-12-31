import { useEffect, useRef, useState } from "react";
import { useLocation } from "react-router";

/**
 * A pop-up opened by a button. Escape, a click elsewhere or following a link closes it; Escape
 * also goes back to the button. Put `box` on the element holding both, and `button` on the button.
 * Where closing moves what's around it, pass "click": closing on "pointerdown" would move a link
 * out from under the press.
 */
export function usePopover<Box extends HTMLElement>(closeOn: "pointerdown" | "click" = "pointerdown") {
  const [open, setOpen] = useState(false);
  const box = useRef<Box>(null);
  const button = useRef<HTMLButtonElement>(null);
  const location = useLocation();

  useEffect(() => setOpen(false), [location.pathname, location.search, location.hash]);
  useEffect(() => {
    if (!open) return;
    const onPointer = (event: MouseEvent) => {
      if (!box.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpen(false);
        button.current?.focus();
      }
    };
    document.addEventListener(closeOn, onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener(closeOn, onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [open, closeOn]);

  return { open, setOpen, box, button };
}
