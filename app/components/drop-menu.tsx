import { useEffect, useRef, type ReactNode } from "react";

import "~/components/drop-menu.css";

/**
 * A menu that drops open from its button: Immersive's Doorways, and ☰ on phones in the Members area and
 * the console, each listing every page, as the side menu does on wider screens. It closes once a page in it is chosen, on Escape, and on a
 * click outside it.
 */
export function DropMenu({ summary, label, className, panelClassName, children }: {
  summary: ReactNode;
  label?: string;
  className: string;
  panelClassName: string;
  children: ReactNode;
}) {
  const menu = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    const close = (event: Event) => {
      const details = menu.current;
      if (!details?.open) return;
      if (event instanceof KeyboardEvent) {
        if (event.key !== "Escape") return;
        details.open = false;
        details.querySelector("summary")?.focus();
      } else if (!details.contains(event.target as Node)) {
        details.open = false;
      }
    };
    document.addEventListener("pointerdown", close);
    document.addEventListener("keydown", close);
    return () => {
      document.removeEventListener("pointerdown", close);
      document.removeEventListener("keydown", close);
    };
  }, []);
  return (
    <details
      ref={menu}
      className={className}
      onClick={(event) => {
        if ((event.target as HTMLElement).closest("a")) event.currentTarget.open = false;
      }}
    >
      <summary aria-label={label} data-tour={label ? "menu" : undefined}>{summary}</summary>
      <div className={`text-white ${panelClassName}`}>{children}</div>
    </details>
  );
}
