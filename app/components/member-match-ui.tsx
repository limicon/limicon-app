import { useEffect, useId, useState } from "react";
import { Link } from "react-router";

import { AdminTag, Avatar } from "~/components/profile-ui";
import { easedProgress } from "~/lib/eased-progress";
import { distanceLabel, type MyMatch } from "~/lib/member-matching";

/** About how long a run of matching takes, for pacing the progress bar. */
const TYPICAL_MATCHING_MS = 6000;

/**
 * The bar shown while matching runs. Matching can't say how far along it is, so the bar eases
 * toward 90% and fills when `done`. It has no value for screen readers, which hear only that it's
 * working. Under reduced motion it steps once a second instead of gliding.
 */
export function MatchingProgress({ done }: { done: boolean }) {
  const labelId = useId();
  const [elapsed, setElapsed] = useState(0);
  useEffect(() => {
    if (done) return;
    const start = performance.now();
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const timer = setInterval(() => setElapsed(performance.now() - start), reduce ? 1000 : 200);
    return () => clearInterval(timer);
  }, [done]);
  const percent = done ? 100 : easedProgress(elapsed, TYPICAL_MATCHING_MS);
  return (
    <div role="progressbar" aria-labelledby={labelId}>
      <p id={labelId} className="font-medium">Calculating your best matches…</p>
      <div className="mt-3 h-2.5 w-full max-w-md overflow-hidden rounded-full bg-brand-c9dadc dark:bg-brand-24363b">
        <div
          className="h-full rounded-full bg-brand-15383f transition-[width] duration-200 ease-linear motion-reduce:transition-none dark:bg-brand-e3eef0"
          style={{ width: `${percent}%` }}
        />
      </div>
    </div>
  );
}

/** The "72% match" pill on AI search results and on the Matches tab. */
export const matchBadge = "rounded-full bg-brand-15383f px-3 py-0.5 text-sm font-semibold text-white dark:bg-brand-e3eef0 dark:text-brand-15383f";

/** A list of the member's matches, each with a percentage, why they match and how far away they live. */
export function MatchList({ matches, empty }: { matches: MyMatch[]; empty: string }) {
  if (matches.length === 0) return <p className="mt-3">{empty}</p>;
  return (
    <ol className="mt-3 grid gap-3">
      {matches.map((match) => {
        const distance = distanceLabel(match.miles);
        return (
          <li key={match.id} className="flex gap-4 rounded-lg border border-brand-c9dadc p-4 dark:border-brand-24363b">
            <Avatar name={match.name} avatarKey={match.avatarKey} className="size-14 shrink-0 text-lg" />
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-baseline justify-between gap-x-4">
                <span>
                  <Link to={`/members/people/${match.id}`} className="text-lg font-semibold underline-offset-2 hover:underline">
                    {match.name}
                  </Link>
                  {match.isAdmin && <AdminTag />}
                </span>
                <span className={matchBadge}>{match.percent}% match</span>
              </div>
              {(match.headline || match.location || distance) && (
                <p className="text-sm opacity-75">{[match.headline, match.location, distance].filter(Boolean).join(" · ")}</p>
              )}
              {match.reason && <p className="mt-2">{match.reason}</p>}
            </div>
          </li>
        );
      })}
    </ol>
  );
}
