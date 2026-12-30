import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { useNavigate } from "react-router";

import { primaryButton, secondaryButton } from "~/components/admin-ui";
import { installPrompt, isApplePhone, isInApp, onInstallChange, takeInstallPrompt } from "~/components/install-prompt";

const WORKER = "/phone-alerts-worker.js";

type Reply = { on: boolean; sent?: boolean };

async function post(intent: "on" | "check" | "off" | "test", subscription: PushSubscription): Promise<Reply> {
  const { endpoint, keys } = subscription.toJSON();
  const body = new FormData();
  for (const [name, value] of Object.entries({ intent, endpoint, p256dh: keys?.p256dh, auth: keys?.auth })) body.set(name, value ?? "");
  const response = await fetch("/phone-alerts", { method: "POST", body });
  if (!response.ok) throw new Error(`Phone notifications answered ${response.status}`);
  return (await response.json()) as Reply;
}

const canAlert = () => "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;

async function currentSubscription(): Promise<PushSubscription | null> {
  const worker = await navigator.serviceWorker.getRegistration("/");
  return (await worker?.pushManager.getSubscription()) ?? null;
}

/**
 * For the Members area and the console: after someone signs out and in again, notifications they had
 * on in this browser go on; and a tapped one opens here when its page is already open.
 */
export function useKeepPhoneNotifications() {
  const navigate = useNavigate();
  useEffect(() => {
    if (!canAlert()) return;
    // Offline or between deploys: the next visit tries again.
    currentSubscription().then((subscription) => subscription && post("check", subscription)).catch(() => {});
    const open = (event: MessageEvent) => {
      const message = event.data as { type?: string; path?: string } | null;
      if (message?.type === "open-page" && /^\/(admin|members)([/?#]|$)/.test(message.path ?? "")) void navigate(message.path!);
    };
    navigator.serviceWorker.addEventListener("message", open);
    return () => navigator.serviceWorker.removeEventListener("message", open);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
}

type State = "checking" | "home-screen" | "unsupported" | "blocked" | "off" | "on";

/** Turns notifications on or off for the phone or computer in hand. What it hears of is ticked beside it. */
export function ThisDevice({ pushKey }: { pushKey: string }) {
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
    run("Notifications couldn't be turned on. Check your connection and try again.", async () => {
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
    run("Notifications couldn't be turned off. Check your connection and try again.", async () => {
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
        setNote({ problem: true, text: "Notifications had stopped on this device. Turn them on again." });
      } else if (!reply.sent) throw new Error("Not sent");
      else setNote({ problem: false, text: "Sent. If nothing shows in a few seconds, check this device's own notification settings for LIMICON or your browser." });
    });

  return (
    <div role="group" aria-label="Notifications on this device" className="rounded-lg border border-brand-c9dadc p-4 dark:border-brand-24363b">
      {state === "checking" && <p>Checking this device…</p>}
      {state === "home-screen" && (
        <p>
          <span className="font-medium">To get notifications on this phone, <a href="#phone-app" className="underline">add LIMICON to your Home Screen</a> first,</span>{" "}
          then open it from there and come back to Settings. It needs iOS 16.4 or later.
        </p>
      )}
      {state === "unsupported" && <p>This browser can&apos;t show notifications. Try Chrome, Edge, Firefox or Safari, outside a private window.</p>}
      {state === "blocked" && <p>Notifications from Limicon are blocked on this device. Allow them in your phone&apos;s or browser&apos;s notification settings, then reload this page.</p>}
      {state === "off" && (
        <>
          <p>Notifications are off on this device. Turn them on to get what you tick under Phone. Do this once on each phone or computer.</p>
          <button type="button" onClick={turnOn} disabled={busy} className={`${primaryButton} mt-3`}>{busy ? "Turning on…" : "Turn on notifications on this device"}</button>
        </>
      )}
      {state === "on" && (
        <>
          <p className="font-medium">✓ Notifications are on for this device.</p>
          <div className="mt-3 flex flex-wrap gap-3">
            <button type="button" onClick={test} disabled={busy} className={secondaryButton}>Send a test</button>
            <button type="button" onClick={turnOff} disabled={busy} className={secondaryButton}>Turn off on this device</button>
          </div>
        </>
      )}
      <p role="status" className={`mt-3 text-sm font-medium empty:hidden ${note?.problem ? "text-[#B3261E] dark:text-[#F2B8B5]" : ""}`}>{note?.text}</p>
    </div>
  );
}

/** How to put LIMICON on this phone's Home Screen: a button where the browser offers one, steps where it doesn't. */
export function AddToPhone() {
  const prompt = useSyncExternalStore(onInstallChange, installPrompt, () => null);
  const [kind, setKind] = useState<"checking" | "app" | "apple" | "android" | "computer">("checking");
  useEffect(() => {
    setKind(isInApp() ? "app" : isApplePhone() ? "apple" : /Android/.test(navigator.userAgent) ? "android" : "computer");
  }, []);

  if (kind === "app") return <p className="mt-2">✓ You&apos;re using LIMICON from your Home Screen.</p>;
  return (
    <>
      <p className="mt-2">Put LIMICON on your Home Screen. It opens full screen like any other app, and it can send you notifications. There&apos;s nothing to download from an app store.</p>
      {prompt ? (
        <button type="button" onClick={() => void takeInstallPrompt()} className={`${primaryButton} mt-4`}>Add LIMICON to this {kind === "android" ? "phone" : "device"}</button>
      ) : kind === "apple" ? (
        <ol className="mt-3 list-decimal space-y-1 pl-6">
          <li>In Safari, tap the Share button (a square with an arrow pointing up). It may be behind the ••• button.</li>
          <li>Tap Add to Home Screen. If you see Open as Web App, leave it on. Then tap Add.</li>
          <li>Open LIMICON from your Home Screen and sign in once more, with Google or with the code we email you.</li>
        </ol>
      ) : kind === "android" ? (
        <ol className="mt-3 list-decimal space-y-1 pl-6">
          <li>In Chrome, tap the ⋮ menu.</li>
          <li>Tap Add to Home screen, then Install.</li>
        </ol>
      ) : (
        <p className="mt-3">On your phone, sign in to Limicon and open Settings to see how.</p>
      )}
    </>
  );
}
