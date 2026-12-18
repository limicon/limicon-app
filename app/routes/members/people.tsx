import { useState } from "react";
import { Form, Link, useFetcher, useNavigation } from "react-router";

import { card, inputClass, primaryButton, secondaryButton } from "~/components/admin-ui";
import { AdminTag, Avatar } from "~/components/profile-ui";
import { servicesContext } from "~/context";
import { searchesWithAi } from "~/lib/ai-integration";
import { MATCH_QUERY_MAX } from "~/lib/member-match";
import { matchMembers, MatchUnavailable, type MemberMatch } from "~/lib/member-match.server";
import { distanceLabel, orderMatches, type MatchOrder, type MyMatch, type MyMatches } from "~/lib/member-matching";
import { aiLevelOf, listDirectory, listMatchCandidates, type DirectoryEntry } from "~/lib/profiles.server";
import type { Route } from "./+types/people";

export function meta({}: Route.MetaArgs) {
  return [{ title: "All members · Community · Members · Limicon" }];
}

type Search =
  /** AI's matches, then members who keep AI off their profile and have the search's exact words. */
  | { kind: "matches"; matches: MemberMatch[]; withoutAi: DirectoryEntry[] }
  /** Exact words, because the member chose no AI, or AI matching is off or failed. */
  | { kind: "words"; members: DirectoryEntry[]; why: "exact" | "unset" | "failed" };

/**
 * Members who list themselves, A to Z. The Filter (`?q=`) asks Claude which members fit it best
 * (app/lib/member-match.server.ts), or, for members whose AI setting is No integration, lists
 * members whose profiles have its exact words; a keyword from a profile (`?keyword=`) lists who
 * shares it. Only profiles at full AI integration are sent to Claude. Emails never appear here
 * (PRD PRO-2).
 */
export async function loader({ request, context }: Route.LoaderArgs) {
  const services = context.get(servicesContext);
  const db = services.db();
  const userId = services.viewer!.userId;
  const url = new URL(request.url);
  const keyword = url.searchParams.get("keyword")?.trim().slice(0, 150) || null;
  const query = url.searchParams.get("q")?.trim().slice(0, MATCH_QUERY_MAX) || null;
  // The member's AI setting decides whether the Filter uses AI (app/lib/ai-integration.ts).
  const noAi = !searchesWithAi(await aiLevelOf(db, userId));

  let search: Search | null = null;
  if (query && noAi) {
    search = { kind: "words", members: await listDirectory(db, { words: query }), why: "exact" };
  } else if (query) {
    const apiKey = services.settings.anthropicApiKey;
    if (apiKey) {
      try {
        const [matches, withoutAi] = await Promise.all([
          listMatchCandidates(db, userId).then((candidates) => matchMembers(apiKey, query, candidates)),
          listDirectory(db, { words: query, readByAi: false }),
        ]);
        search = { kind: "matches", matches, withoutAi: withoutAi.filter((m) => m.id !== userId) };
      } catch (error) {
        if (!(error instanceof MatchUnavailable)) throw error;
        console.error("Member matching failed", error.message);
        search = { kind: "words", members: await listDirectory(db, { words: query }), why: "failed" };
      }
    } else {
      search = { kind: "words", members: await listDirectory(db, { words: query }), why: "unset" };
    }
  }
  const members = search ? [] : await listDirectory(db, { keyword });
  return { members, search, keyword, query, noAi, userId };
}

export default function People({ loaderData }: Route.ComponentProps) {
  const { members, search, keyword, query, noAi, userId } = loaderData;
  const navigation = useNavigation();
  const searching = navigation.state === "loading" && navigation.location.pathname === "/members/people" && new URLSearchParams(navigation.location.search).has("q");
  const searchingWithAi = searching && !noAi;

  return (
    <div>
      <Link to="/members/community" className="text-sm underline">← Back to Community</Link>
      <header className="mt-3 mb-6 flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-3xl font-semibold">All members</h1>
          <p className="mt-2 max-w-[68ch]">Everyone in Limicon, A to Z, or the people who best fit what you’re looking for.</p>
        </div>
        <Link to={`/members/people/${userId}`} className={secondaryButton}>Your profile</Link>
      </header>

      <FilterBar key={query ?? ""} query={query} noAi={noAi} searching={searching} searchingWithAi={searchingWithAi} />

      <MyMatchesSection />

      <section aria-labelledby="members-heading" className="mt-8" aria-busy={searching}>
        {searchingWithAi ? (
          <p role="status" className="text-lg">Reading profiles to find your best matches. This takes a few seconds…</p>
        ) : search?.kind === "matches" ? (
          <Matches matches={search.matches} withoutAi={search.withoutAi} query={query!} />
        ) : search?.kind === "words" ? (
          <>
            <h2 id="members-heading" className="text-xl font-semibold" aria-live="polite">
              Members with “{query}”<span className="ml-2 text-base font-normal opacity-75">{search.members.length}</span>
            </h2>
            <p className="mt-1 text-sm opacity-80">
              {search.why === "exact"
                ? "Members whose profiles have every word you typed, found without AI, as your AI setting asks."
                : `${search.why === "failed" ? "AI matching isn’t working right now" : "AI matching isn’t switched on yet"}, so these are members whose profiles have every word you typed.`}
            </p>
            <Link to="/members/people" className="mt-1 inline-block underline">Show everyone</Link>
            <MemberList members={search.members} empty="No members have those words on their profiles." />
          </>
        ) : (
          <>
            <h2 id="members-heading" className="text-xl font-semibold" aria-live="polite">
              {keyword ? <>Members with “{keyword}”</> : "Members"}
              <span className="ml-2 text-base font-normal opacity-75">{members.length}</span>
            </h2>
            {keyword && <Link to="/members/people" className="mt-1 inline-block underline">Show everyone</Link>}
            <MemberList members={members} empty={keyword ? "No members match yet." : "No members have listed themselves yet."} />
          </>
        )}
      </section>
    </div>
  );
}

/**
 * The Filter: one search bar. The member's AI setting in Settings decides whether it uses AI, and
 * the hint in the box says which kind of search it will run. Keyed by the search, so it starts
 * fresh after each one.
 */
function FilterBar({ query, noAi, searching, searchingWithAi }: { query: string | null; noAi: boolean; searching: boolean; searchingWithAi: boolean }) {
  return (
    <Form method="get" role="search" className="grid gap-2">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <label htmlFor="q" className="text-lg font-semibold">Filter:</label>
        <input
          id="q"
          name="q"
          type="search"
          defaultValue={query ?? ""}
          maxLength={MATCH_QUERY_MAX}
          aria-describedby="q-help"
          placeholder={noAi ? "Search by exact words" : "AI-assisted search for better connections"}
          className={`${inputClass} min-w-0 flex-1 basis-72`}
        />
        <button type="submit" className={primaryButton} disabled={searching}>
          {searchingWithAi ? "Matching…" : searching ? "Filtering…" : "Filter"}
        </button>
      </div>
      <p id="q-help" className="max-w-[75ch] text-sm opacity-80">
        Search members by name, company, skills, interests, projects or anything else on their profiles.{" "}
        {noAi
          ? "Your AI setting is No integration, so this finds just the words you type."
          : "AI finds close meanings too and lists the people who fit best first, with how well each one matches and why."}{" "}
        You choose how much AI helps you in <Link to="/members/settings" className="underline">Settings</Link>.
      </p>
    </Form>
  );
}

const matchBadge = "rounded-full bg-brand-15383f px-3 py-0.5 text-sm font-semibold text-white dark:bg-brand-e3eef0 dark:text-brand-15383f";

function Matches({ matches, withoutAi, query }: { matches: MemberMatch[]; withoutAi: DirectoryEntry[]; query: string }) {
  return (
    <>
      <h2 id="members-heading" className="text-xl font-semibold" aria-live="polite">
        Best matches for “{query}”<span className="ml-2 text-base font-normal opacity-75">{matches.length}</span>
      </h2>
      <Link to="/members/people" className="mt-1 inline-block underline">Show everyone</Link>
      {matches.length === 0 ? (
        <p className="mt-4">Nobody’s profile fits that yet. Try describing it another way, or with fewer details.</p>
      ) : (
        <ol className="mt-4 grid gap-3">
          {matches.map((match) => (
            <li key={match.id} className={`${card} flex gap-4`}>
              <Avatar name={match.name} avatarKey={match.avatarKey} className="size-16 shrink-0 text-lg" />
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
                {(match.headline || match.location) && (
                  <p className="text-sm opacity-75">{[match.headline, match.location].filter(Boolean).join(" · ")}</p>
                )}
                <p className="mt-2">{match.reason}</p>
              </div>
            </li>
          ))}
        </ol>
      )}
      <p className="mt-4 text-sm opacity-75">Matches come from AI reading members’ profiles, so check a profile before reaching out.</p>
      {withoutAi.length > 0 && (
        <div className="mt-8">
          <h3 className="text-lg font-semibold">More members with your exact words</h3>
          <p className="mt-1 text-sm opacity-80">These members keep AI off their profiles, so they’re found by the words you typed instead.</p>
          <MemberList members={withoutAi} empty="" />
        </div>
      )}
    </>
  );
}

/**
 * View my matches: the five members most like the viewer and the five least like them. Matching
 * takes a few seconds, so it loads only when opened.
 */
function MyMatchesSection() {
  const fetcher = useFetcher<MyMatches>();
  const [order, setOrder] = useState<MatchOrder>("match");
  const result = fetcher.data;

  return (
    <details
      className={`${card} mt-8`}
      onToggle={(event) => {
        if (event.currentTarget.open && fetcher.state === "idle" && !fetcher.data) fetcher.load("/members/people/matches");
      }}
    >
      <summary className="cursor-pointer text-xl font-semibold">View my matches</summary>
      <div className="mt-4" aria-live="polite" aria-busy={fetcher.state !== "idle"}>
        {fetcher.state !== "idle" || !result ? (
          <p role="status">Comparing your profile with everyone else’s. This takes a few seconds…</p>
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
    </details>
  );
}

function MatchList({ matches, empty }: { matches: MyMatch[]; empty: string }) {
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

function MemberList({ members, empty }: { members: DirectoryEntry[]; empty: string }) {
  if (members.length === 0) return <p className="mt-4">{empty}</p>;
  return (
    <ul className="mt-4 grid gap-3 sm:grid-cols-2">
      {members.map((member) => (
        <li key={member.id} className={`${card} flex gap-4`}>
          <Avatar name={member.name} avatarKey={member.avatarKey} className="size-14 text-lg" />
          <div className="min-w-0">
            <Link to={`/members/people/${member.id}`} className="text-lg font-semibold underline-offset-2 hover:underline">
              {member.name}
            </Link>
              {member.isAdmin && <AdminTag />}
            {member.headline && <p className="line-clamp-2">{member.headline}</p>}
            {member.location && <p className="text-sm opacity-75">{member.location}</p>}
            {member.keywords.length > 0 && (
              <p className="mt-1 line-clamp-1 text-sm opacity-80">{member.keywords.slice(0, 6).join(" · ")}</p>
            )}
          </div>
        </li>
      ))}
    </ul>
  );
}
