import { Form, Link, useNavigation } from "react-router";

import { card, inputClass, primaryButton, secondaryButton } from "~/components/admin-ui";
import { Avatar } from "~/components/profile-ui";
import { servicesContext } from "~/context";
import { MATCH_QUERY_MAX } from "~/lib/member-match";
import { matchMembers, MatchUnavailable, type MemberMatch } from "~/lib/member-match.server";
import { listDirectory, listMatchCandidates, type DirectoryEntry } from "~/lib/profiles.server";
import type { Route } from "./+types/people";

export function meta({}: Route.MetaArgs) {
  return [{ title: "All members · Community · Members · Limicon" }];
}

type Search =
  | { kind: "matches"; matches: MemberMatch[] }
  /** Matching is off or failed, so these are members whose profiles contain the words. */
  | { kind: "words"; members: DirectoryEntry[]; why: "unset" | "failed" };

/**
 * Members who list themselves, A to Z. A search (`?q=`) asks Claude which members fit it best
 * (app/lib/member-match.server.ts); a keyword from a profile (`?keyword=`) lists who shares it.
 * Emails never appear here (PRD PRO-2).
 */
export async function loader({ request, context }: Route.LoaderArgs) {
  const services = context.get(servicesContext);
  const db = services.db();
  const userId = services.viewer!.userId;
  const url = new URL(request.url);
  const keyword = url.searchParams.get("keyword")?.trim().slice(0, 150) || null;
  const query = url.searchParams.get("q")?.trim().slice(0, MATCH_QUERY_MAX) || null;

  let search: Search | null = null;
  if (query) {
    const apiKey = services.settings.anthropicApiKey;
    if (apiKey) {
      try {
        search = { kind: "matches", matches: await matchMembers(apiKey, query, await listMatchCandidates(db, userId)) };
      } catch (error) {
        if (!(error instanceof MatchUnavailable)) throw error;
        console.error("Member matching failed", error.message);
        search = { kind: "words", members: await listDirectory(db, { query }), why: "failed" };
      }
    } else {
      search = { kind: "words", members: await listDirectory(db, { query }), why: "unset" };
    }
  }
  const members = search ? [] : await listDirectory(db, { keyword });
  return { members, search, keyword, query, userId };
}

export default function People({ loaderData }: Route.ComponentProps) {
  const { members, search, keyword, query, userId } = loaderData;
  const navigation = useNavigation();
  const searching = navigation.state === "loading" && navigation.location.pathname === "/members/people" && new URLSearchParams(navigation.location.search).has("q");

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

      <Form method="get" role="search" className="grid gap-2">
        <label htmlFor="q" className="font-semibold">Find people</label>
        <p id="q-help" className="max-w-[75ch] text-sm opacity-80">
          Describe who or what you’re looking for, in your own words or as a few keywords. AI reads members’ profiles and
          lists the people who fit, best match first, with how well each one matches and why.
        </p>
        <div className="flex flex-wrap gap-2">
          <input
            id="q"
            name="q"
            type="search"
            defaultValue={query ?? ""}
            maxLength={MATCH_QUERY_MAX}
            aria-describedby="q-help"
            placeholder="For example: someone in the Midwest who is working on regenerative farming"
            className={`${inputClass} min-w-0 flex-1 basis-80`}
          />
          <button type="submit" className={primaryButton} disabled={searching}>{searching ? "Matching…" : "Find matches"}</button>
        </div>
      </Form>

      <section aria-labelledby="members-heading" className="mt-8" aria-busy={searching}>
        {searching ? (
          <p role="status" className="text-lg">Reading profiles to find your best matches. This takes a few seconds…</p>
        ) : search?.kind === "matches" ? (
          <Matches matches={search.matches} query={query!} />
        ) : search?.kind === "words" ? (
          <>
            <h2 id="members-heading" className="text-xl font-semibold" aria-live="polite">
              Members matching “{query}”<span className="ml-2 text-base font-normal opacity-75">{search.members.length}</span>
            </h2>
            <p className="mt-1 text-sm opacity-80">
              {search.why === "failed" ? "AI matching isn’t working right now, so these" : "AI matching isn’t switched on yet, so these"} are
              members whose names or keywords contain your words.
            </p>
            <Link to="/members/people" className="mt-1 inline-block underline">Show everyone</Link>
            <MemberList members={search.members} empty="No members match yet." />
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

function Matches({ matches, query }: { matches: MemberMatch[]; query: string }) {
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
                  <Link to={`/members/people/${match.id}`} className="text-lg font-semibold underline-offset-2 hover:underline">
                    {match.name}
                  </Link>
                  <span className="rounded-full bg-brand-15383f px-3 py-0.5 text-sm font-semibold text-white dark:bg-brand-e3eef0 dark:text-brand-15383f">
                    {match.percent}% match
                  </span>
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
    </>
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
