/**
 * The browser's offer to install LIMICON on this device (docs/feature-phone-app.md). Chrome and Edge
 * make it once, soon after a page loads, so it's kept from the first page on for Settings' button.
 */
type InstallPrompt = Event & { prompt: () => Promise<unknown> };

let offered: InstallPrompt | null = null;
const listeners = new Set<() => void>();
const offer = (next: InstallPrompt | null) => {
  offered = next;
  for (const listener of listeners) listener();
};

if (typeof window !== "undefined") {
  window.addEventListener("beforeinstallprompt", (event) => {
    // Settings asks instead of the browser's own banner, which would cover whatever page is open.
    event.preventDefault();
    offer(event as InstallPrompt);
  });
  window.addEventListener("appinstalled", () => offer(null));
}

export const installPrompt = () => offered;

export function onInstallChange(listener: () => void) {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

/** Shows the browser's own question. Each offer can be used once. */
export async function takeInstallPrompt() {
  const prompt = offered;
  offer(null);
  await prompt?.prompt();
}

/** An iPhone or iPad; an iPad calls itself a Mac, but has a touch screen. */
export const isApplePhone = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.userAgent.includes("Macintosh") && navigator.maxTouchPoints > 1);

/** Whether this page was opened from the Home Screen, as an app. */
export const isInApp = () => window.matchMedia("(display-mode: standalone)").matches;
