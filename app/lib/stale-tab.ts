/**
 * Decisions for a tab whose code a deploy has replaced (docs/strategy-deployment.md). The browser
 * side lives in components/use-stale-tab.ts.
 */

/** The shortest gap between a tab's own checks of `/version`. */
export const CHECK_GAP_MS = 10 * 60_000;

/** How long a dismissed new-version banner stays away. */
export const DISMISS_FOR_MS = 8 * 60 * 60_000;

/** How old a remembered navigation can be and still be resumed after a reload. */
export const RESUME_WITHIN_MS = 10_000;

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
 * Where an in-app page navigation is going, or null when none is underway. Form posts don't
 * count: they keep their typed input on the page.
 */
export function pageNavigationTarget(navigation: PendingNavigation): string | null {
  if (navigation.state !== "loading" || navigation.formMethod || !navigation.location) return null;
  const { pathname, search, hash } = navigation.location;
  return pathname + search + hash;
}

/**
 * Where a stale tab should load a whole page instead of finishing an in-app navigation, or null to
 * let it finish.
 */
export function documentLoadPath(stale: boolean, navigation: PendingNavigation): string | null {
  return stale ? pageNavigationTarget(navigation) : null;
}

/**
 * Whether the latest thing the tab asked the server for was sending a form, by page or by fetcher.
 * It stays true once the form's response is in, until the next page navigation.
 */
export function lastRequestWasSubmission(
  previous: boolean,
  navigation: PendingNavigation,
  fetchers: { formMethod?: string }[],
): boolean {
  const sends = (formMethod?: string) => formMethod !== undefined && formMethod.toUpperCase() !== "GET";
  if (sends(navigation.formMethod) || fetchers.some((fetcher) => sends(fetcher.formMethod))) return true;
  return navigation.state === "idle" ? previous : false;
}

/**
 * Whether an error page should reload by itself. Only a stale tab gains from it, and only once for
 * its build, so a page that keeps failing can't keep reloading. After a form was sent, a silent
 * reload could look as though it had saved.
 */
export function shouldReloadErrorPage(tab: {
  stale: boolean;
  afterSubmission: boolean;
  build: string;
  /** The build this tab last reloaded an error page from, if any. */
  reloadedFrom: string | null;
}): boolean {
  return tab.stale && !tab.afterSubmission && tab.reloadedFrom !== tab.build;
}

/** A page navigation remembered while it loads, in case a reload cuts it off. */
export type RememberedNavigation = { from: string; to: string; at: number };

/**
 * Where to go after a reload cut off a navigation, or null. When a deploy has removed the code
 * for the page a tab is going to, React Router reloads the page the tab is still on; resuming
 * sends the member on to where they were going, on the new build. Only a reload resumes, and
 * only a navigation from this very page, remembered moments ago: a page loaded any other way,
 * such as by typing its address while a click was still loading, leaves that click behind.
 * `loadType` is the page load's `PerformanceNavigationTiming.type`.
 */
export function navigationToResume(stored: string | null, currentPath: string, now: number, loadType: string | undefined): string | null {
  if (!stored || loadType !== "reload") return null;
  let remembered: Partial<RememberedNavigation>;
  try {
    remembered = JSON.parse(stored) as Partial<RememberedNavigation>;
  } catch {
    return null;
  }
  const { from, to, at } = remembered;
  if (typeof from !== "string" || typeof to !== "string" || typeof at !== "number") return null;
  // Only a path on this site: never an address another page could have planted.
  if (!to.startsWith("/") || to.startsWith("//")) return null;
  if (from !== currentPath || to === from || now - at > RESUME_WITHIN_MS || now < at) return null;
  return to;
}
