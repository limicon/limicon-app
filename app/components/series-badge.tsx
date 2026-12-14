/** Marks one date of a repeating session on the schedule. */
export function SeriesBadge({ recurring }: { recurring: boolean }) {
  if (!recurring) return null;
  return (
    <span className="inline-flex items-center gap-1 rounded-full bg-brand-e6f5f6 px-2 py-0.5 text-sm font-semibold text-brand-15383f dark:bg-brand-1c3a40 dark:text-brand-cdebef">
      <svg aria-hidden="true" viewBox="0 0 16 16" className="size-3.5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
        <path d="M13 6.5A5 5 0 0 0 4 4.2L2.5 5.5M3 9.5a5 5 0 0 0 9 2.3l1.5-1.3" />
        <path d="M2.5 2.5v3h3M13.5 13.5v-3h-3" />
      </svg>
      Recurring session
    </span>
  );
}

/**
 * Marks a session that continues on Liminal Calendar beyond Limicon (LIM-3). Violet, a color no
 * session type uses, so it isn't read as a type; its text says what it means.
 */
export function YearRoundBadge({ yearRound }: { yearRound: boolean }) {
  if (!yearRound) return null;
  return (
    <span className="inline-flex items-center gap-1 rounded-full bg-[#F1EAF8] px-2 py-0.5 text-sm font-semibold text-[#3E2A57] dark:bg-[#33263F] dark:text-[#E4D6F3]">
      <svg aria-hidden="true" viewBox="0 0 16 16" className="size-3.5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
        <circle cx="8" cy="8" r="2.5" />
        <path d="M8 1.5v1.5M8 13v1.5M1.5 8H3M13 8h1.5M3.4 3.4l1.1 1.1M11.5 11.5l1.1 1.1M3.4 12.6l1.1-1.1M11.5 4.5l1.1-1.1" />
      </svg>
      Offered Year Round
    </span>
  );
}
