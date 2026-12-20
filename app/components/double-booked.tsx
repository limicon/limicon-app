/** Red on white, readable in both themes: the one color the schedule keeps for being in two places at once. */
const RED = "bg-[#B3261E] text-white";
/** The outline of a double-booked block in a calendar view. */
export const DOUBLE_BOOKED_RING = "outline-2 -outline-offset-2 outline-[#B3261E] dark:outline-[#F2B8B5]";

const listed = new Intl.ListFormat("en-US");

/** What else the viewer is booked for at the same time, in red. `booked` is false before they've said they're going. */
export function DoubleBooked({ clashes, booked = true, className = "" }: { clashes: string[]; booked?: boolean; className?: string }) {
  if (!clashes.length) return null;
  return (
    <p className={`flex items-start gap-2 justify-self-start rounded-lg px-3 py-1.5 text-sm font-semibold [overflow-wrap:anywhere] ${RED} ${className}`}>
      <span aria-hidden="true">⚠</span>
      <span>{booked ? "Double booked" : "You're already booked then"}: {listed.format(clashes)}</span>
    </p>
  );
}

/** Goes before a double-booked title where there's little room, so short blocks say it too. */
export const doubleBookedMark = (clashes: string[] | undefined) =>
  clashes?.length ? <span aria-hidden="true" className="text-[#B3261E] dark:text-[#F2B8B5]">⚠ </span> : null;

/** The same in a word, for a block or list in a calendar view. */
export function DoubleBookedTag({ clashes }: { clashes: string[] | undefined }) {
  if (!clashes?.length) return null;
  return <span title={`Same time as ${listed.format(clashes)}`} className={`block w-fit max-w-full shrink-0 truncate rounded px-1 text-xs font-semibold ${RED}`}>Double booked</span>;
}
