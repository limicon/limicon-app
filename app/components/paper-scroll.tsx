import type { ReactNode } from "react";

/** Words on paper that unrolls top to bottom, over the dock at night: the look of the About page, the FAQ and, on phones, the bottles' messages. */
export function PaperScroll({ className = "", children }: { className?: string; children: ReactNode }) {
  return (
    <div className={`lc-scroll ${className}`}>
      <i className="lc-roll lc-roll-up" aria-hidden="true" />
      {children}
      <i className="lc-roll lc-roll-down" aria-hidden="true" />
    </div>
  );
}
