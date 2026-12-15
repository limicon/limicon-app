import type { ReactNode } from "react";

/** Why Host a session is grayed out while the Host a Session form is off (CAL-9). */
export const HOST_FORM_CLOSED = "The Host a Session form isn't open yet.";

/** Why Host a session and Schedule are grayed out for members once Limicon has ended. */
export const LIMICON_ENDED = "Limicon has ended, so the schedule and hosting are closed.";

/**
 * A button or link as members see it while what it opens is closed: in its place and grayed
 * out, so they know it's off, but not a link. `className` is the live version's. `reason` says
 * why, on hover and to screen readers; it's the Host a Session form being off unless given.
 */
export function HostClosed({ className, reason = HOST_FORM_CLOSED, children }: { className: string; reason?: string; children: ReactNode }) {
  return (
    <span aria-disabled="true" title={reason} className={`${className} cursor-not-allowed opacity-50`}>
      {children}
      <span className="sr-only"> ({reason})</span>
    </span>
  );
}
