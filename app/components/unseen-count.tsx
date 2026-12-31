/** A number in red beside Announcements in the menu ("3 new" to screen readers): posts the member hasn't seen yet. */
export function UnseenCount({ count }: { count: number }) {
  if (count <= 0) return null;
  return (
    <span className="ml-2 inline-block rounded-full bg-[#B3261E] px-2 py-0.5 text-xs font-bold whitespace-nowrap text-white">
      {count}
      <span className="sr-only"> new</span>
    </span>
  );
}

/**
 * A number in soft gold beside a form's name ("1 to share" to screen readers), kept short so the menu item stays on one line: forms the member is invited to fill in after a
 * session. Gold, like Members home's Session Harvest count, so it reads as an invitation, not a chore.
 */
export function ToShareCount({ count }: { count: number }) {
  if (count <= 0) return null;
  return (
    <span className="ml-2 inline-block rounded-full bg-[#F3D9A0] px-2 py-0.5 text-xs font-bold whitespace-nowrap text-[#5C3A0C]">
      {count}
      <span className="sr-only"> to share</span>
    </span>
  );
}
