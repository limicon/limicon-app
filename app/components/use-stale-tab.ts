import { useEffect, useSyncExternalStore } from "react";
import { useNavigation } from "react-router";

import { BUILD_ID } from "~/lib/build-id";
import { documentLoadPath, isStaleBuild, shouldCheckVersion } from "~/lib/stale-tab";

/*
 * Whether a deploy has replaced this tab's code (docs/strategy-deployment.md). Kept outside React
 * so it survives in-app navigation and every part of the page shares one answer.
 */
let stale = false;
let lastCheckedAt = Date.now();
let pollers = 0;
const listeners = new Set<() => void>();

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

/**
 * Keeps the tab's answer current and acts on it: checks when the member comes back to the tab, at
 * most every 10 minutes and never while it's hidden, and once the tab is stale, loads the next
 * page whole so it arrives on the new build.
 */
export function useStaleTabCheck() {
  useEffect(() => {
    const check = () => {
      if (document.visibilityState === "visible") void checkLiveBuild();
    };
    window.addEventListener("focus", check);
    document.addEventListener("visibilitychange", check);
    return () => {
      window.removeEventListener("focus", check);
      document.removeEventListener("visibilitychange", check);
    };
  }, []);

  const isStale = useTabIsStale();
  const navigation = useNavigation();
  useEffect(() => {
    const path = documentLoadPath(isStale, navigation);
    if (path) window.location.assign(path);
  }, [isStale, navigation]);
}
