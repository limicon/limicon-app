/** Limits for the Community page, shared by its server code and its forms. */
export const COMMUNITY_POST_MAX = 5000;
export const FEED_PAGE = 30;
/** Photos on the Photos tab per page: a grid of three or four across. */
export const PHOTOS_PAGE = 48;

/** Most recent activity (a new post or comment; not a like or an edit) first, or newest post first. */
export type FeedSort = "activity" | "newest";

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
