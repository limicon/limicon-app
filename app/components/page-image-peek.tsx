import { useEffect, useRef, useState } from "react";

/**
 * "view page image" on Dreamy and Immersive's photo pages: it fades the page away so the whole photo
 * shows, and a click anywhere or Escape brings the page back. The layout calls this once and puts
 * `exit` at its root, which the CSS (members-sky.css) leaves visible while the page fades; `show`
 * opens it from wherever the link sits: Dreamy's menu, or Immersive's corner.
 */
export function usePageImagePeek() {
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
  return {
    show: () => setOpen(true),
    exit: open ? (
      <button ref={exit} type="button" className="mem-peek-exit" onClick={() => setOpen(false)}>
        <span className="mem-peek-hint">Click anywhere to return</span>
      </button>
    ) : null,
  };
}

/** The link itself: small and plain, an option rather than a feature. */
export function PageImageLink({ onClick, className }: { onClick: () => void; className: string }) {
  return (
    <button type="button" className={className} onClick={onClick}>
      view page image
    </button>
  );
}
