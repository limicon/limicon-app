/**
 * Runs in the home page before React has loaded, which can take seconds on a phone. A tap on a
 * Register link then would open registration as an ordinary link, with no dive and no bubbles, so
 * this holds the tap, starts hiding what the dive hides, and leaves word for the dock, which dives
 * as soon as it can. If React hasn't loaded in 6 seconds, the link opens after all.
 */
export const EARLY_DIVE_SCRIPT = `addEventListener("click", function (e) {
  var page = document.documentElement;
  var link = e.target.closest && e.target.closest('a[href="/tickets"]');
  if (!link || "hydrated" in page.dataset || !document.querySelector(".lc-dock")) return;
  if (e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
  e.preventDefault();
  if ("dive" in page.dataset) return;
  page.dataset.dive = "";
  page.classList.add("lc-diving");
  setTimeout(function () { if (!("hydrated" in page.dataset)) location.href = link.href; }, 6000);
}, true);`;

/** Whether a tap is waiting for the dock to dive. Asking takes it, so it dives once. */
export function takeEarlyDive(): boolean {
  const { dataset } = document.documentElement;
  const waiting = "dive" in dataset;
  delete dataset.dive;
  return waiting;
}
