/**
 * My matches on All members (docs/feature-profiles.md → My matches): the members whose profiles
 * are most and least like the viewer's, by the cosine similarity of their profile vectors.
 */
import type { MatchCandidate } from "~/lib/profiles.server";

/** How many most-alike and least-alike members My matches shows. */
export const MY_MATCHES = 5;

/** The longest profile text sent to the embedding model, well inside its 8,192-token limit. */
const TEXT_MAX = 8000;

export type MatchOrder = "match" | "distance";

export type MyMatch = {
  id: string;
  name: string;
  avatarKey: string | null;
  isAdmin: boolean;
  headline: string | null;
  location: string | null;
  /** How alike their profiles are, 0 to 100. */
  percent: number;
  /** Roughly how far apart the two members live, or null when either location couldn't be placed. */
  miles: number | null;
  /** A sentence from Claude on what they share or how they differ, when it could write one. */
  reason: string | null;
  /** Whether they take private messages, looked up fresh each time the match is shown. */
  allowMessages: boolean;
};

export type MyMatches =
  | { status: "ok"; most: MyMatch[]; least: MyMatch[]; placed: boolean }
  /** The member turned AI matching off in Settings. */
  | { status: "opted-out" }
  /** Their profile says too little to match on yet. */
  | { status: "empty-profile" }
  /** Matching isn't set up, or Workers AI failed. */
  | { status: "unavailable" };

/**
 * What a member's vector is made from: what they do and care about. Their name and location are
 * left out, so two people aren't called alike for sharing a first name or a city; distance is
 * its own sort.
 */
export function matchingText(c: MatchCandidate): string {
  return [
    c.headline,
    c.titles.length > 0 && `Titles: ${c.titles.join(", ")}`,
    c.businessName && `Organization: ${c.businessName}`,
    c.skills.length > 0 && `Skills: ${c.skills.join(", ")}`,
    c.interests.length > 0 && `Interests: ${c.interests.join(", ")}`,
    ...c.projects.map((p) => `Project: ${[p.keywords, p.description].filter(Boolean).join(" — ")}`),
    c.bio && `About: ${c.bio}`,
  ]
    .filter((line): line is string => Boolean(line && line.trim()))
    .join("\n")
    .slice(0, TEXT_MAX);
}

/** The hex SHA-256 of a profile's text, so only profiles that changed are embedded again. */
export async function textHash(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** A cosine similarity as a percentage, held to 0–100. */
export function similarityPercent(similarity: number): number {
  return Math.round(Math.min(1, Math.max(0, similarity)) * 100);
}

type Point = { latitude: number | null; longitude: number | null };

/** The distance in miles between two points on the globe, or null when either is missing. */
export function milesBetween(a: Point, b: Point): number | null {
  if (a.latitude == null || a.longitude == null || b.latitude == null || b.longitude == null) return null;
  const rad = Math.PI / 180;
  const dLat = (b.latitude - a.latitude) * rad;
  const dLon = (b.longitude - a.longitude) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.latitude * rad) * Math.cos(b.latitude * rad) * Math.sin(dLon / 2) ** 2;
  return Math.round(3958.8 * 2 * Math.asin(Math.min(1, Math.sqrt(h))));
}

/**
 * The most alike members, best first, and the least alike, least alike first, never the same
 * person in both. Ties keep a steady order by id.
 */
export function pickMatches<T extends { id: string; similarity: number }>(scored: T[], count = MY_MATCHES): { most: T[]; least: T[] } {
  const sorted = [...scored].sort((a, b) => b.similarity - a.similarity || a.id.localeCompare(b.id));
  const most = sorted.slice(0, count);
  const least = sorted.slice(Math.max(count, sorted.length - count)).reverse();
  return { most, least };
}

/**
 * Matches in the order the member chose: best match first, or closest first with members whose
 * distance is unknown last, in match order.
 */
export function orderMatches(matches: MyMatch[], order: MatchOrder, least = false): MyMatch[] {
  const byMatch = (a: MyMatch, b: MyMatch) => (least ? a.percent - b.percent : b.percent - a.percent);
  if (order === "match") return [...matches].sort(byMatch);
  return [...matches].sort((a, b) => {
    if (a.miles == null || b.miles == null) return a.miles == null ? (b.miles == null ? byMatch(a, b) : 1) : -1;
    return a.miles - b.miles || byMatch(a, b);
  });
}

export type SavedMatches = Extract<MyMatches, { status: "ok" }>;

export type MatchChanges =
  /** Different people are in the top or bottom matches; `topNew` and `bottomNew` name who's new in each. */
  | { status: "changed"; top: boolean; bottom: boolean; topNew: string[]; bottomNew: string[] }
  | { status: "same" }
  /** They haven't opened My matches, so there's nothing to compare. */
  | { status: "never-opened" }
  | { status: "opted-out" }
  | { status: "empty-profile" };

/** Compares who the member last saw as their top and bottom matches with who they'd see now, whatever the order. */
export function changedMatches(
  last: { most: { id: string }[]; least: { id: string }[] },
  now: { most: { id: string }[]; least: { id: string }[] },
  nameOf: (id: string) => string,
): MatchChanges {
  const compare = (before: { id: string }[], after: { id: string }[]) => {
    const seen = new Set(before.map((m) => m.id));
    const fresh = after.filter((m) => !seen.has(m.id));
    return { changed: fresh.length > 0 || after.length !== seen.size, fresh: fresh.map((m) => nameOf(m.id)) };
  };
  const top = compare(last.most, now.most);
  const bottom = compare(last.least, now.least);
  if (!top.changed && !bottom.changed) return { status: "same" };
  return { status: "changed", top: top.changed, bottom: bottom.changed, topNew: top.fresh, bottomNew: bottom.fresh };
}

/**
 * A result saved earlier in the day, as it stands now: members who have since left, stopped being
 * listed or turned AI matching down are dropped, and the rest show their current name, picture,
 * headline and location, and whether they take messages.
 */
export function freshenSaved(saved: SavedMatches, current: MatchCandidate[]): SavedMatches {
  const byId = new Map(current.map((c) => [c.id, c]));
  const freshen = (list: MyMatch[]) =>
    list.flatMap((m) => {
      const c = byId.get(m.id);
      return c ? [{ ...m, name: c.name, avatarKey: c.avatarKey, isAdmin: c.isAdmin, headline: c.headline, location: c.location, allowMessages: c.allowMessages }] : [];
    });
  return { ...saved, most: freshen(saved.most), least: freshen(saved.least) };
}

/**
 * Whether a run is worth keeping for the day: Claude wrote every sentence, or wasn't asked to.
 * A run whose sentences failed is shown but not saved, so the next opening tries again.
 */
export function isWorthSaving(result: SavedMatches, wroteReasons: boolean): boolean {
  return !wroteReasons || [...result.most, ...result.least].every((m) => m.reason != null);
}

/** "12 miles away", or "Nearby" under one mile. */
export function distanceLabel(miles: number | null): string | null {
  if (miles == null) return null;
  if (miles < 1) return "Nearby";
  return `${miles.toLocaleString("en-US")} ${miles === 1 ? "mile" : "miles"} away`;
}
