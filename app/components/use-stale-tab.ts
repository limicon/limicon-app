import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { useFetchers, useNavigation } from "react-router";

import { BUILD_ID } from "~/lib/build-id";
import {
  documentLoadPath,
  isStaleBuild,
  lastRequestWasSubmission,
  navigationToResume,
  pageNavigationTarget,
  type RememberedNavigation,
  shouldCheckVersion,
  shouldReloadErrorPage,
} from "~/lib/stale-tab";

/*
 * Whether a deploy has replaced this tab's code (docs/strategy-deployment.md). Kept outside React
 * so it survives in-app navigation and every part of the page shares one answer.
 */
let stale = false;
let lastCheckedAt = Date.now();
let pollers = 0;
const listeners = new Set<() => void>();

/** Whether the tab's latest request sent a form. Kept outside React for the error page to read. */
let afterSubmission = false;

/** Set once a page restored by Back is reloading, so an error on it in the meantime stays quiet. */
let reloadingRestoredPage = false;

/** History changes held back while a whole page load is underway (`loadWhole`), or null when none is. */
let heldChanges: (() => void)[] | null = null;
let releaseTimer: number | undefined;

/** How long a whole page load has to arrive before the page's history changes stop waiting for it. */
const HOLD_HISTORY_MS = 5_000;

/** Where a page navigation in progress is going, kept for the reload a deploy can force. */
const PENDING_KEY = "limicon-pending-navigation";

/** The build an error page last reloaded itself from. */
const ERROR_RELOAD_KEY = "limicon-error-reloaded-from";

/**
 * Marks a poll whose responses carry the live build as running, such as the Members header's
 * checks of `/members/alerts`. While one runs, the tab never asks `/version` itself. Returns the
 * function that marks it stopped.
 */
export function startLiveBuildPoll() {
  pollers += 1;
  return () => {
    pollers -= 1;
  };
}

/** Records the build a server response reported. */
export function noteLiveBuild(build: unknown) {
  lastCheckedAt = Date.now();
  if (stale || !isStaleBuild(BUILD_ID, build)) return;
  stale = true;
  for (const listener of listeners) listener();
}

/** Asks `/version` which build is live; `force` skips the gap between checks. */
export async function checkLiveBuild({ force = false } = {}) {
  if (!force && !shouldCheckVersion({ now: Date.now(), lastCheckedAt, stale, polled: pollers > 0 })) return;
  lastCheckedAt = Date.now();
  try {
    // The tab's own build is only there so Workers Logs show how old open tabs get.
    const response = await fetch(`/version?build=${encodeURIComponent(BUILD_ID)}`, { cache: "no-store" });
    if (response.ok) noteLiveBuild(((await response.json()) as { build?: unknown }).build);
  } catch {
    // Offline or mid-deploy: the next check tries again.
  }
}

export function useTabIsStale(): boolean {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => stale,
    () => false,
  );
}

function currentPath() {
  return window.location.pathname + window.location.search + window.location.hash;
}

/**
 * Loads `path` whole. React Router carries on loading it in-app meanwhile, and if it finishes first
 * it adds the page to the history, then the whole load adds it again, so Back seems to do nothing.
 * Its history changes wait here instead: the whole load discards them, and if it never arrives,
 * such as when the member stays to keep unsaved work, they go ahead.
 */
function loadWhole(path: string) {
  window.clearTimeout(releaseTimer);
  if (!heldChanges) {
    const held: (() => void)[] = (heldChanges = []);
    for (const method of ["pushState", "replaceState"] as const) {
      window.history[method] = (...change) => void held.push(() => window.history[method](...change));
    }
    window.addEventListener("pageshow", reloadRestoredPage);
  }
  releaseTimer = window.setTimeout(() => {
    const held = heldChanges ?? [];
    heldChanges = null;
    // The browser's own methods are on the prototype, under the ones set above.
    delete (window.history as Partial<History>).pushState;
    delete (window.history as Partial<History>).replaceState;
    window.removeEventListener("pageshow", reloadRestoredPage);
    for (const change of held) change();
  }, HOLD_HISTORY_MS);
  window.location.assign(path);
}

/**
 * Reloads a page that Back restored after a whole page load took the tab away from it. Such a page
 * comes back still trying to leave, or already showing the page it was leaving for.
 */
function reloadRestoredPage(event: PageTransitionEvent) {
  if (!event.persisted) return;
  // Before React Router's own listener, which would fail the navigation and show an error under
  // the address of the page the member just came back from. This one was added first.
  event.stopImmediatePropagation();
  reloadingRestoredPage = true;
  // React Router also gives up on a timer, which would show the error and change the address
  // before the reload lands. The reload replaces this page, so none of its timers matter now.
  for (let id = window.setTimeout(() => {}); id > 0; id--) window.clearTimeout(id);
  try {
    // Otherwise the reload would resume the navigation the member came back from.
    sessionStorage.removeItem(PENDING_KEY);
  } catch {
    // Storage can be off; then nothing was remembered.
  }
  window.location.reload();
}

/**
 * Keeps the tab's answer current and acts on it:
 * - checks `/version` when the member comes back to the tab, at most every 10 minutes and never
 *   while it's hidden;
 * - once the tab is stale, loads the next page whole so it arrives on the new build;
 * - remembers where each page navigation is going while it loads. If the page's code is gone
 *   because a deploy replaced it, React Router reloads the page the tab is still on, and on that
 *   reload this sends the member on to where they were going;
 * - reloads a page that Back restores from the browser's memory halfway through leaving it.
 */
export function useStaleTabCheck() {
  const navigation = useNavigation();
  const leaving = useRef(false);
  useEffect(() => {
    leaving.current = navigation.state !== "idle";
  }, [navigation]);

  useEffect(() => {
    try {
      const loadType = (performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming | undefined)?.type;
      const resume = navigationToResume(sessionStorage.getItem(PENDING_KEY), currentPath(), Date.now(), loadType);
      sessionStorage.removeItem(PENDING_KEY);
      if (resume) {
        window.location.replace(resume);
        return;
      }
    } catch {
      // Storage can be off; then nothing was remembered.
    }

    const check = () => {
      if (document.visibilityState === "visible") void checkLiveBuild();
    };
    const onPageShow = (event: PageTransitionEvent) => {
      if (leaving.current) reloadRestoredPage(event);
    };
    window.addEventListener("focus", check);
    document.addEventListener("visibilitychange", check);
    window.addEventListener("pageshow", onPageShow);
    return () => {
      window.removeEventListener("focus", check);
      document.removeEventListener("visibilitychange", check);
      window.removeEventListener("pageshow", onPageShow);
    };
  }, []);

  const fetchers = useFetchers();
  useEffect(() => {
    afterSubmission = lastRequestWasSubmission(afterSubmission, navigation, fetchers);
  }, [navigation, fetchers]);

  const isStale = useTabIsStale();
  useEffect(() => {
    const path = documentLoadPath(isStale, navigation);
    if (path) {
      loadWhole(path);
      return;
    }
    try {
      const to = pageNavigationTarget(navigation);
      if (to) {
        const remembered: RememberedNavigation = { from: currentPath(), to, at: Date.now() };
        sessionStorage.setItem(PENDING_KEY, JSON.stringify(remembered));
      } else if (navigation.state === "idle") {
        sessionStorage.removeItem(PENDING_KEY);
      }
    } catch {
      // Storage can be off; a cut-off navigation then just isn't resumed.
    }
  }, [isStale, navigation]);
}

/**
 * For error pages. Code a deploy replaced can fail against the new server, so this asks which build
 * is live, and reloads the page onto it when `shouldReloadErrorPage` allows. `reloading` is true
 * from then on; `stale` without it means the member has to choose to reload. `afterSubmission` says
 * whether what they last sent may be lost.
 */
export function useStaleErrorPage(): { stale: boolean; reloading: boolean; afterSubmission: boolean } {
  const isStale = useTabIsStale();
  const [reloading, setReloading] = useState(false);

  useEffect(() => {
    void checkLiveBuild({ force: true });
  }, []);

  useEffect(() => {
    // The page is already on its way out, and reloading would cut that off.
    if (reloadingRestoredPage || heldChanges) return;
    try {
      const reloadedFrom = sessionStorage.getItem(ERROR_RELOAD_KEY);
      if (!shouldReloadErrorPage({ stale: isStale, afterSubmission, build: BUILD_ID, reloadedFrom })) return;
      sessionStorage.setItem(ERROR_RELOAD_KEY, BUILD_ID);
    } catch {
      // Storage can be off; then nothing would stop a second reload, so leave it to the member.
      return;
    }
    setReloading(true);
    window.location.reload();
  }, [isStale]);

  return { stale: isStale, reloading: reloading || reloadingRestoredPage || heldChanges !== null, afterSubmission };
}
