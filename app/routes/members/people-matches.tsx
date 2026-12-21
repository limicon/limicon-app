import { useEffect, useState } from "react";
import { Link, useFetcher } from "react-router";

import { card } from "~/components/admin-ui";
import { MatchingProgress, MatchList } from "~/components/member-match-ui";
import { PeopleHeader } from "~/components/people-tabs";
import { servicesContext } from "~/context";
import { orderMatches, type MatchOrder, type MyMatches } from "~/lib/member-matching";
import { savedMatchesForToday } from "~/lib/member-matching.server";
import { getViewerZone } from "~/lib/viewer-zone.server";
import type { Route } from "./+types/people-matches";

export function meta({}: Route.MetaArgs) {
  return [{ title: "Matches · Members · Limicon" }];
}

export async function loader({ request, context }: Route.LoaderArgs) {
  const services = context.get(servicesContext);
  const sql = services.db();
  const userId = services.viewer!.userId;
  const { zone } = await getViewerZone(sql, userId, request.headers.get("Cookie"));
  return { userId, saved: await savedMatchesForToday(sql, userId, zone) };
}

/** How long the full progress bar shows before the results replace it. */
const FILLED_PAUSE_MS = 300;

/**
 * The Matches tab: the five members most like the viewer and the five least like them. Matching
 * runs once a day: a result saved today shows at once. Otherwise matching takes a few seconds, so
 * the page opens with a progress bar and loads them from `/members/people/matches/data`.
 */
export default function Matches({ loaderData }: Route.ComponentProps) {
  const { saved } = loaderData;
  const fetcher = useFetcher<MyMatches>();
  const [order, setOrder] = useState<MatchOrder>("match");
  const fetched = fetcher.data;
  const [showFetched, setShowFetched] = useState(false);

  const { load } = fetcher;
  useEffect(() => {
    if (!saved) load("/members/people/matches/data");
  }, [load, saved]);
  // Let the bar show full for a moment, so it's seen to finish, before the results replace it.
  useEffect(() => {
    if (!fetched) return;
    const timer = setTimeout(() => setShowFetched(true), FILLED_PAUSE_MS);
    return () => clearTimeout(timer);
  }, [fetched]);
  const result = saved ?? (showFetched ? fetched : undefined);

  return (
    <div>
      <PeopleHeader userId={loaderData.userId} intro="The members whose profiles are most like yours, and the ones least like yours." />

      <section aria-labelledby="matches-heading" className={card}>
        <h2 id="matches-heading" className="sr-only">Your matches</h2>
        <div aria-live="polite" aria-busy={!result}>
          {!result ? (
            <MatchingProgress done={fetched != null} />
          ) : result.status === "opted-out" ? (
            <p>
              Your AI setting keeps AI away from your profile, so it isn’t compared with anyone’s. Choose Full integration in{" "}
              <Link to="/members/settings" className="underline">Settings</Link> to see your matches.
            </p>
          ) : result.status === "empty-profile" ? (
            <p>
              There isn’t enough on your profile to match yet. Add a headline, skills, interests, projects or a bio on{" "}
              <Link to="/members/profile" className="underline">Edit profile</Link>, then come back.
            </p>
          ) : result.status === "unavailable" ? (
            <p>Matching isn’t working right now. Please try again later.</p>
          ) : (
            <>
              <p className="max-w-[75ch] text-sm opacity-80">
                AI compares what’s on your profile with everyone else’s who lets it, and gives each person a percent match.
                Members who chose less than full AI integration in Settings aren’t included.
              </p>
              <fieldset className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2">
                <legend className="sr-only">Order matches by</legend>
                <span className="font-medium" aria-hidden>Order by</span>
                {(["match", "distance"] as const).map((value) => (
                  <label key={value} className="flex items-center gap-2">
                    <input type="radio" name="match-order" value={value} checked={order === value} onChange={() => setOrder(value)} className="size-4" />
                    {value === "match" ? "Best match" : "Closest to me"}
                  </label>
                ))}
              </fieldset>
              {order === "distance" && !result.placed && (
                <p className="mt-2 text-sm opacity-80">
                  Add where you live on <Link to="/members/profile" className="underline">Edit profile</Link> to sort by distance.
                </p>
              )}
              <h3 className="mt-6 text-lg font-semibold">Most alike</h3>
              <MatchList matches={orderMatches(result.most, order)} empty="Nobody else has a profile to compare with yet." />
              <h3 className="mt-8 text-lg font-semibold">Least alike</h3>
              <p className="mt-1 max-w-[75ch]">
                Limicon is a great chance to break out of your comfort zone and get to know people who are different from
                you. These members’ profiles are the least like yours, so say hello and see what you can learn from each other.
              </p>
              <MatchList matches={orderMatches(result.least, order, true)} empty="Not enough members to compare with yet." />
            </>
          )}
        </div>
      </section>
    </div>
  );
}
