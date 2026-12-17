import { Link } from "react-router";

import { AdminTag, Avatar } from "~/components/profile-ui";
import { distanceLabel, type MyMatch } from "~/lib/member-matching";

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
