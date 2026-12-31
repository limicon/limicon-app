import { useState } from "react";
import { Form, Link, useNavigation } from "react-router";

import { card, inputClass, primaryButton, secondaryButton } from "~/components/admin-ui";
import { matchBadge } from "~/components/member-match-ui";
import { PeopleHeader } from "~/components/people-tabs";
import { AdminTag, Avatar } from "~/components/profile-ui";
import { servicesContext } from "~/context";
import { searchesWithAi } from "~/lib/ai-integration";
import { MATCH_QUERY_MAX } from "~/lib/member-match";
import { agoText, visitText } from "~/lib/dashboard";
import { openSort } from "~/lib/list-sort.server";
import { PEOPLE_SORTS, peoplePath, type PeopleSort } from "~/lib/people-sort";
import { startMembersLook } from "~/lib/members-look.server";
import { matchMembers, MatchUnavailable, type MemberMatch } from "~/lib/member-match.server";
import { aiLevelOf, listDirectory, listMatchCandidates, type DirectoryEntry } from "~/lib/profiles.server";
import { getViewerZone } from "~/lib/viewer-zone.server";
import type { Route } from "./+types/people";

export function meta({}: Route.MetaArgs) {
  return [{ title: "Members · Limicon" }];
}

type Search =
  /** AI's matches, then members who keep AI off their profile and have the search's exact words. */
  | { kind: "matches"; matches: MemberMatch[]; withoutAi: DirectoryEntry[] }
  /** Exact words, because the member chose no AI, or AI matching is off or failed. */
  | { kind: "words"; members: DirectoryEntry[]; why: "exact" | "unset" | "failed" };

/**
 * Who has joined since the member last looked, newest first, then everyone who lists themselves, A to Z, or by who joined or updated their profile most recently
 * (`?sort=`), opening in the order the member last used. The Filter (`?q=`) asks Claude which members fit it best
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

  const started = Date.now();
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
  if (search) {
    services.track("member_search", {
      source: search.kind === "matches" ? "ai" : search.why === "failed" ? "failed" : "words",
      results: search.kind === "matches" ? search.matches.length + search.withoutAi.length : search.members.length,
      seconds: Math.round((Date.now() - started) / 100) / 10,
    });
  }
  const sort = await openSort(db, userId, "members", PEOPLE_SORTS.map(({ key }) => key), url.searchParams.get("sort"));
  // Only the full list has the section, so only opening that counts as looking.
  const look = search || keyword ? null : await startMembersLook(db, userId);
  const [members, joined, { zone }] = await Promise.all([
    search ? [] : listDirectory(db, { keyword, sort }),
    look ? listDirectory(db, { sort: "joined", newTo: { id: userId, since: look.since } }) : [],
    getViewerZone(db, userId, request.headers.get("Cookie")),
  ]);
  const newcomers = look && {
    members: withWhen(joined, "joined", zone),
    lastLooked: look.previous && visitText(look.previous, new Date(), zone),
  };
  return { members: withWhen(members, sort, zone), newcomers, search, keyword, query, noAi, userId, sort };
}

/** Each member with the date their list is ordered by, such as "Joined Tuesday". */
function withWhen(members: DirectoryEntry[], sort: PeopleSort, zone: string): (DirectoryEntry & { when: string | null })[] {
  const now = new Date();
  return members.map((member) => {
    const at = sort === "joined" ? member.joinedAt : sort === "updated" ? member.editedAt : null;
    return { ...member, when: at && `${sort === "joined" ? "Joined" : "Updated"} ${agoText(new Date(at), now, zone).replace(/^(Just|Yesterday)/, (word) => word.toLowerCase())}` };
  });
}

export default function People({ loaderData }: Route.ComponentProps) {
  const { members, newcomers, search, keyword, query, noAi, userId, sort } = loaderData;
  const navigation = useNavigation();
  const searching = navigation.state === "loading" && navigation.location.pathname === "/members/people" && new URLSearchParams(navigation.location.search).has("q");
  const searchingWithAi = searching && !noAi;

  return (
    <div>
      <PeopleHeader userId={userId} intro="Everyone in Limicon, or the people who best fit what you’re looking for." />

      {newcomers && <Newcomers {...newcomers} />}

      <FilterBar key={query ?? ""} query={query} noAi={noAi} searching={searching} searchingWithAi={searchingWithAi} />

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
              {keyword ? <>Members with “{keyword}”</> : "All members"}
              <span className="ml-2 text-base font-normal opacity-75">{members.length}</span>
            </h2>
            {keyword && <Link to={peoplePath(sort)} className="mt-1 inline-block underline">Show everyone</Link>}
            <SortLinks sort={sort} keyword={keyword} />
            <MemberList members={members} empty={keyword ? "No members match yet." : "No members have listed themselves yet."} />
          </>
        )}
      </section>
    </div>
  );
}

/** How many newcomers show before Show all. */
const NEWCOMERS_SHOWN = 6;

/**
 * Who has joined since the member last looked, or on their first look, in the past week. It stays
 * when nobody has, saying so, so members know to look here each time.
 */
function Newcomers({ members, lastLooked }: { members: (DirectoryEntry & { when: string | null })[]; lastLooked: string | null }) {
  const [all, setAll] = useState(false);
  const shown = all ? members : members.slice(0, NEWCOMERS_SHOWN);
  return (
    <section aria-labelledby="newcomers-heading" className="mb-8 rounded-lg border-2 border-brand-1f6f86 bg-brand-e3eef0 p-5 dark:border-brand-8cc7d3 dark:bg-brand-16262a">
      <h2 id="newcomers-heading" className="text-xl font-semibold">
        {lastLooked ? "Joined since you last looked" : "New members"}
        <span className="ml-2 text-base font-normal opacity-75">{members.length}</span>
      </h2>
      <p className="mt-1">
        {lastLooked && `You last looked ${lastLooked}. `}
        {members.length > 0 ? "Say hello to the newest members." : "No one new yet. Everyone is below."}
      </p>
      {members.length > 0 && <MemberList members={shown} empty="" />}
      {members.length > shown.length && (
        <button type="button" onClick={() => setAll(true)} className={`${secondaryButton} mt-4`}>Show all {members.length} new members</button>
      )}
    </section>
  );
}

/**
 * Switches the list's order. Links, so each order has an address of its own. They replace the
 * page in the browser's history: Back to a plain address would only show the newest choice again.
 */
function SortLinks({ sort, keyword }: { sort: PeopleSort; keyword: string | null }) {
  return (
    <nav aria-label="Sort members" className="mt-3 flex flex-wrap items-center gap-2">
      <span className="font-medium" aria-hidden="true">Sort by</span>
      {PEOPLE_SORTS.map(({ key, label }) => (
        <Link
          key={key}
          to={peoplePath(key, keyword)}
          preventScrollReset
          replace
          aria-current={key === sort ? "true" : undefined}
          className={`rounded-lg border px-3 py-1.5 text-sm font-semibold ${
            key === sort
              ? "border-brand-15383f bg-brand-15383f text-warm-f3e6d7 dark:border-warm-f3e6d7 dark:bg-warm-f3e6d7 dark:text-brand-15383f"
              : "border-brand-c9dadc bg-white hover:bg-brand-e3eef0 dark:border-brand-24363b dark:bg-brand-12201f dark:hover:bg-brand-24363b"
          }`}
        >
          {label}
        </Link>
      ))}
    </nav>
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

function MemberList({ members, empty }: { members: (DirectoryEntry & { when?: string | null })[]; empty: string }) {
  if (members.length === 0) return <p className="mt-4">{empty}</p>;
  return (
    <ul className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 md:grid-cols-1 lg:grid-cols-2">
      {members.map((member) => (
        <li key={member.id} className={`${card} flex gap-4`}>
          <Avatar name={member.name} avatarKey={member.avatarKey} className="size-14 text-lg" />
          <div className="min-w-0">
            <Link to={`/members/people/${member.id}`} className="text-lg font-semibold wrap-anywhere underline-offset-2 hover:underline">
              {member.name}
            </Link>
              {member.isAdmin && <AdminTag />}
            {member.headline && <p className="line-clamp-2">{member.headline}</p>}
            {member.location && <p className="text-sm opacity-75">{member.location}</p>}
            {member.when && <p className="text-sm opacity-75">{member.when}</p>}
            {member.keywords.length > 0 && (
              <p className="mt-1 line-clamp-1 text-sm opacity-80">{member.keywords.slice(0, 6).join(" · ")}</p>
            )}
          </div>
        </li>
      ))}
    </ul>
  );
}
