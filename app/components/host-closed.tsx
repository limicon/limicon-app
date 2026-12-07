import type { ReactNode } from "react";

/** Why Host a session is grayed out while the Host a Session form is off (CAL-9). */
export const HOST_FORM_CLOSED = "The Host a Session form isn't open yet.";

/**
 * A Host a session button or link as members see it while the form is off: in its place and
 * grayed out, so they know hosting is coming, but not a link. `className` is the live version's.
 */
export function HostClosed({ className, children }: { className: string; children: ReactNode }) {
  return (
    <span aria-disabled="true" title={HOST_FORM_CLOSED} className={`${className} cursor-not-allowed opacity-50`}>
      {children}
      <span className="sr-only"> ({HOST_FORM_CLOSED})</span>
    </span>
  );
}
