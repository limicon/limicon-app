import { useEffect } from "react";
import { useRevalidator } from "react-router";

const CHECK_EVERY_MS = 5_000;

/**
 * Keeps an open chat page current: while the tab is visible, asks `url` every five seconds for
 * the value `field`, and reloads the page's data when it isn't `current`.
 */
export function useReloadOn(url: string, field: string, current: number | string) {
  const revalidator = useRevalidator();
  useEffect(() => {
    let stopped = false;
    const check = async () => {
      if (document.visibilityState !== "visible" || revalidator.state !== "idle") return;
      try {
        const response = await fetch(url, { headers: { Accept: "application/json" } });
        if (!response.ok) return;
        const latest = ((await response.json()) as Record<string, number | string>)[field];
        if (!stopped && latest !== current) await revalidator.revalidate();
      } catch {
        // Offline or between deploys: the next check tries again.
      }
    };
    const timer = window.setInterval(check, CHECK_EVERY_MS);
    document.addEventListener("visibilitychange", check);
    return () => {
      stopped = true;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", check);
    };
  }, [url, field, current, revalidator]);
}
