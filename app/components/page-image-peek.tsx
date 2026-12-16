import { useEffect, useRef, useState } from "react";

/**
 * "view page image", a small link on Dreamy and Immersive's photo pages, off to one side of the page's
 * box: it fades the page away so the whole photo shows, and a click anywhere or Escape brings the page back. The layout
 * renders it as a direct child of its root, which the CSS (members-sky.css) leaves visible.
 */
export function PageImagePeek() {
  const [open, setOpen] = useState(false);
  const exit = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const root = document.documentElement;
    root.classList.toggle("mem-peeking", open);
    if (!open) return;
    exit.current?.focus();
    const onKey = (event: KeyboardEvent) => event.key === "Escape" && setOpen(false);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      root.classList.remove("mem-peeking");
    };
  }, [open]);
  return open ? (
    <button ref={exit} type="button" className="mem-peek-exit" onClick={() => setOpen(false)}>
      <span className="mem-peek-hint">Click anywhere to return</span>
    </button>
  ) : (
    <button type="button" className="mem-peek-open" onClick={() => setOpen(true)}>
      view page image
    </button>
  );
}
