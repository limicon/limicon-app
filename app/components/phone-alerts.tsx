import { useCallback, useEffect, useState } from "react";
import type { NavigateFunction } from "react-router";

import { card, primaryButton, secondaryButton } from "~/components/admin-ui";

const WORKER = "/phone-alerts-worker.js";

type Reply = { on: boolean; sent?: boolean };

async function post(intent: "on" | "check" | "off" | "test", subscription: PushSubscription): Promise<Reply> {
  const { endpoint, keys } = subscription.toJSON();
  const body = new FormData();
  for (const [name, value] of Object.entries({ intent, endpoint, p256dh: keys?.p256dh, auth: keys?.auth })) body.set(name, value ?? "");
  const response = await fetch("/admin/phone-alerts", { method: "POST", body });
  if (!response.ok) throw new Error(`Phone alerts answered ${response.status}`);
  return (await response.json()) as Reply;
}

const canAlert = () => "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;

/** An iPhone or iPad; an iPad calls itself a Mac, but has a touch screen. */
const isApplePhone = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.userAgent.includes("Macintosh") && navigator.maxTouchPoints > 1);

async function currentSubscription(): Promise<PushSubscription | null> {
  const worker = await navigator.serviceWorker.getRegistration("/");
  return (await worker?.pushManager.getSubscription()) ?? null;
}

/**
 * For the Discussions page: after someone signs out and in again, alerts they had on in this
 * browser go on; and a tapped alert opens its post here when the page is already open.
 */
export function useKeepPhoneAlerts(enabled: boolean, navigate: NavigateFunction) {
  useEffect(() => {
    if (!enabled || !canAlert()) return;
    // Offline or between deploys: the next visit tries again.
    currentSubscription().then((subscription) => subscription && post("check", subscription)).catch(() => {});
    const open = (event: MessageEvent) => {
      const message = event.data as { type?: string; path?: string } | null;
      if (message?.type === "open-discussion" && message.path?.startsWith("/admin/")) void navigate(message.path);
    };
    navigator.serviceWorker.addEventListener("message", open);
    return () => navigator.serviceWorker.removeEventListener("message", open);
  }, [enabled]); // eslint-disable-line react-hooks/exhaustive-deps
}

type State = "checking" | "home-screen" | "unsupported" | "blocked" | "off" | "on";

/** Turns Discussions' alerts on or off for this phone or computer (docs/feature-admin-console.md → Phone alerts). */
export function PhoneAlerts({ pushKey }: { pushKey: string }) {
  const [state, setState] = useState<State>("checking");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ problem: boolean; text: string } | null>(null);

  const look = useCallback(async () => {
    if (!canAlert()) return setState(isApplePhone() ? "home-screen" : "unsupported");
    if (Notification.permission === "denied") return setState("blocked");
    const subscription = await currentSubscription();
    setState(subscription && (await post("check", subscription)).on ? "on" : "off");
  }, []);
  useEffect(() => {
    look().catch(() => setState("off"));
  }, [look]);

  /** Runs a button's work once at a time; `failed` is what to say when it can't be done. */
  async function run(failed: string, work: () => Promise<void>) {
    setBusy(true);
    setNote(null);
    try {
      await work();
    } catch {
      setNote({ problem: true, text: failed });
    } finally {
      setBusy(false);
    }
  }

  const turnOn = () =>
    run("Alerts couldn't be turned on. Check your connection and try again.", async () => {
      // Asked first, while the press still counts: iPhones refuse to ask later.
      const permission = await Notification.requestPermission();
      if (permission === "denied") return setState("blocked");
      if (permission !== "granted") return;
      await navigator.serviceWorker.register(WORKER, { scope: "/" });
      const worker = await navigator.serviceWorker.ready;
      // One left from before may be tied to an earlier key, so start afresh.
      await (await worker.pushManager.getSubscription())?.unsubscribe();
      const subscription = await worker.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: pushKey });
      setState((await post("on", subscription)).on ? "on" : "off");
    });

  const turnOff = () =>
    run("Alerts couldn't be turned off. Check your connection and try again.", async () => {
      const subscription = await currentSubscription();
      if (subscription) {
        await post("off", subscription);
        await subscription.unsubscribe();
      }
      setState("off");
    });

  const test = () =>
    run("The test couldn't be sent. Try again in a minute.", async () => {
      const subscription = await currentSubscription();
      const reply = subscription ? await post("test", subscription) : { on: false };
      if (!reply.on) {
        setState("off");
        setNote({ problem: true, text: "Alerts had stopped on this device. Turn them on again." });
      } else if (!reply.sent) throw new Error("Not sent");
      else setNote({ problem: false, text: "Sent. If nothing shows in a few seconds, check this device's own notification settings for this site or app." });
    });

  return (
    <section id="phone-alerts" className={`${card} mb-6 max-w-3xl`} aria-labelledby="phone-alerts-heading">
      <h2 id="phone-alerts-heading" className="text-lg font-semibold">Phone alerts</h2>
      <p className="mt-1 text-sm">
        A notification on this phone or computer as soon as anyone posts or comments in Discussions, even with the site closed. Posts you ignore stay quiet unless someone
        tags you. Alerts show the start of the message, on your lock screen too. Turn them on separately on each device. They work without email.
      </p>
      <div className="mt-4">
        {state === "checking" && <p>Checking this device…</p>}
        {state === "home-screen" && (
          <>
            <p className="font-medium">On an iPhone or iPad, add this site to your Home Screen first:</p>
            <ol className="mt-2 list-decimal space-y-1 pl-6">
              <li>Open this page in Safari and tap the Share button (a square with an arrow pointing up). It may be behind the ••• button.</li>
              <li>Tap Add to Home Screen. If you see Open as Web App, leave it on. Then tap Add.</li>
              <li>Open Limicon Team from your Home Screen and sign in there with Continue with Google. An emailed sign-in link opens in Safari instead.</li>
              <li>In Discussions, tap Get phone alerts.</li>
            </ol>
            <p className="mt-2 text-sm opacity-80">If it still shows these steps, update your iPhone: alerts need iOS 16.4 or later.</p>
          </>
        )}
        {state === "unsupported" && <p>This browser can&apos;t show alerts. Try Chrome, Edge, Firefox or Safari, outside a private window.</p>}
        {state === "blocked" && <p>Notifications from this site are blocked on this device. Allow them in your browser&apos;s or phone&apos;s notification settings, then reload this page.</p>}
        {state === "off" && <button type="button" onClick={turnOn} disabled={busy} className={primaryButton}>{busy ? "Turning on…" : "Turn on alerts on this device"}</button>}
        {state === "on" && (
          <>
            <p className="font-medium">Alerts are on for this device.</p>
            <div className="mt-3 flex flex-wrap gap-3">
              <button type="button" onClick={test} disabled={busy} className={primaryButton}>Send a test alert</button>
              <button type="button" onClick={turnOff} disabled={busy} className={secondaryButton}>Turn off</button>
            </div>
          </>
        )}
        <p role="status" className={`mt-3 text-sm font-medium empty:hidden ${note?.problem ? "text-[#B3261E] dark:text-[#F2B8B5]" : ""}`}>{note?.text}</p>
      </div>
    </section>
  );
}
