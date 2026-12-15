/**
 * Decisions for a tab whose code a deploy has replaced (docs/strategy-deployment.md). The browser
 * side lives in components/use-stale-tab.ts.
 */

/** The shortest gap between a tab's own checks of `/version`. */
export const CHECK_GAP_MS = 10 * 60_000;

/** How long a dismissed new-version banner stays away. */
export const DISMISS_FOR_MS = 8 * 60 * 60_000;

/** Whether the build a server reported differs from the tab's own. */
export function isStaleBuild(tabBuild: string, liveBuild: unknown): boolean {
  return typeof liveBuild === "string" && liveBuild !== "" && liveBuild !== tabBuild;
}

/**
 * Whether the tab should ask `/version` now. A tab already known to be stale has nothing to learn,
 * and one running a poll whose responses carry the live build hears of a deploy from that poll.
 */
export function shouldCheckVersion({ now, lastCheckedAt, stale, polled }: {
  now: number;
  lastCheckedAt: number;
  stale: boolean;
  polled: boolean;
}): boolean {
  return !stale && !polled && now - lastCheckedAt >= CHECK_GAP_MS;
}

/** When the banner was last dismissed, from its stored value. */
export function parseDismissedAt(stored: string | null): number | null {
  const at = Number(stored);
  return stored !== null && Number.isFinite(at) && at > 0 ? at : null;
}

/** Whether to show the new-version banner. */
export function shouldShowNewVersionBanner(stale: boolean, dismissedAt: number | null, now: number): boolean {
  return stale && (dismissedAt === null || now - dismissedAt >= DISMISS_FOR_MS);
}

type PendingNavigation = {
  state: "idle" | "loading" | "submitting";
  formMethod?: string;
  location?: { pathname: string; search: string; hash: string };
};

/**
 * Where a stale tab should load a whole page instead of finishing an in-app navigation, or null to
 * let it finish. Only page loads qualify: a form post keeps its typed input on the page.
 */
export function documentLoadPath(stale: boolean, navigation: PendingNavigation): string | null {
  if (!stale || navigation.state !== "loading" || navigation.formMethod || !navigation.location) return null;
  const { pathname, search, hash } = navigation.location;
  return pathname + search + hash;
}
