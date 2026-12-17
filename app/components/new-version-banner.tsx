import { useEffect, useState } from "react";

import { useTabIsStale } from "~/components/use-stale-tab";
import { parseDismissedAt, shouldShowNewVersionBanner } from "~/lib/stale-tab";

const DISMISSED_KEY = "limicon-new-version-dismissed";

/**
 * Tells a member whose tab is running replaced code that a new version is out. It never reloads
 * by itself, so nothing typed is lost; a dismissal keeps it away for 8 hours.
 */
export function NewVersionBanner() {
  const stale = useTabIsStale();
  const [dismissedAt, setDismissedAt] = useState<number | null>(null);
  const [, setFocusedAt] = useState(0);

  useEffect(() => {
    try {
      setDismissedAt(parseDismissedAt(localStorage.getItem(DISMISSED_KEY)));
    } catch {
      // Storage can be off; then no dismissal was kept.
    }
    // A dismissal runs out while the tab is away, so look again when the member comes back.
    const onFocus = () => setFocusedAt(Date.now());
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, []);

  if (!shouldShowNewVersionBanner(stale, dismissedAt, Date.now())) return null;

  const dismiss = () => {
    const at = Date.now();
    try {
      localStorage.setItem(DISMISSED_KEY, String(at));
    } catch {
      // Storage can be off; the dismissal then lasts until the page reloads.
    }
    setDismissedAt(at);
  };

  return (
    <div
      role="status"
      className="fixed inset-x-4 bottom-20 z-40 flex items-center gap-3 rounded-lg border border-[#9DB5B9] bg-white px-4 py-3 text-[#15383F] shadow-lg sm:right-auto sm:bottom-4 sm:max-w-md dark:border-[#3A5359] dark:bg-[#12201F] dark:text-[#E3EEF0]"
    >
      <p className="flex-1">
        A new version of the app is ready.{" "}
        <button type="button" onClick={() => window.location.reload()} className="font-semibold underline">
          Reload
        </button>{" "}
        when you're ready.
      </p>
      <button type="button" onClick={dismiss} aria-label="Dismiss" className="rounded-lg px-2 text-xl leading-none opacity-70 hover:opacity-100">
        ×
      </button>
    </div>
  );
}
