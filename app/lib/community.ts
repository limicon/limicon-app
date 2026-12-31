/** Limits for the Community page, shared by its server code and its forms. */
export const COMMUNITY_POST_MAX = 5000;
export const FEED_PAGE = 30;
/** Photos on the Photos tab per page: a grid of three or four across. */
export const PHOTOS_PAGE = 48;

/** Most recent activity (a new post or comment; not a like or an edit) first, or newest post first. */
export const FEED_SORTS = ["activity", "newest"] as const;
export type FeedSort = (typeof FEED_SORTS)[number];

/** The longest account an admin can give of how a report was addressed. */
export const HOW_ADDRESSED_MAX = 1000;

/** Checks the form that marks a report addressed: its box ticked, and how it was addressed. */
export function checkAddressed(form: { get(name: string): unknown }): { ok: true; how: string } | { ok: false; problem: string } {
  const value = form.get("how");
  const how = typeof value === "string" ? value.trim() : "";
  if (form.get("addressed") !== "on") return { ok: false, problem: "Tick the box to say it's been addressed." };
  if (!how) return { ok: false, problem: "Say how it was addressed, for the team's record." };
  if ([...how].length > HOW_ADDRESSED_MAX) return { ok: false, problem: `Keep it to ${HOW_ADDRESSED_MAX} characters.` };
  return { ok: true, how };
}

/**
 * Where a member's notification about a post or comment opens: a Community post alone, or the
 * Announcements page at the comment or post. The bell and notification emails both link here.
 */
export function notificationPath(n: { place: "community" | "updates"; postId: string | null; commentId: string | null }): string {
  const anchor = n.commentId ? `#comment-${n.commentId}` : "";
  return n.place === "updates" ? `/members/updates${anchor || `#post-${n.postId}`}` : `/members/community?post=${n.postId}${anchor}`;
}
