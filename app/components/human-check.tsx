import { useEffect, useRef } from "react";
import { useRouteLoaderData } from "react-router";

import { HUMAN_CHECK_ORIGIN, type HumanCheckAction } from "~/lib/human-check";

type Turnstile = {
  render: (box: HTMLElement, options: Record<string, unknown>) => string;
  reset: (id: string) => void;
  remove: (id: string) => void;
};
const turnstile = () => (window as unknown as { turnstile?: Turnstile }).turnstile;

let loading: Promise<void> | null = null;
/** Loads Cloudflare's script once a page, the first time a form needs it. */
function load(): Promise<void> {
  return (loading ??= new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = `${HUMAN_CHECK_ORIGIN}/turnstile/v0/api.js?render=explicit`;
    script.onload = () => resolve();
    script.onerror = () => {
      loading = null;
      script.remove();
      reject(new Error("The human check didn't load"));
    };
    document.head.appendChild(script);
  }));
}

/**
 * Cloudflare's "Verify you are human" checkbox, inside a form anyone can post, which it adds its answer
 * to. Nothing shows until its keys are set. An answer works once, so `spent` changing to something
 * new asks again: pass the server's refusal.
 */
export function HumanCheck({ action, theme, spent }: { action: HumanCheckAction; theme: "light" | "dark"; spent?: unknown }) {
  const onPublic = useRouteLoaderData<{ humanCheckKey?: string | null }>("routes/public/layout");
  const inMembers = useRouteLoaderData<{ humanCheckKey?: string | null }>("routes/members/layout");
  const siteKey = (onPublic ?? inMembers)?.humanCheckKey;
  const box = useRef<HTMLDivElement>(null);
  const widget = useRef<string | null>(null);

  useEffect(() => {
    if (!siteKey) return;
    let gone = false;
    load().then(() => {
      if (!gone && box.current) widget.current = turnstile()?.render(box.current, { sitekey: siteKey, action, theme, size: "flexible" }) ?? null;
    }, (error) => console.warn(error));
    return () => {
      gone = true;
      if (widget.current) turnstile()?.remove(widget.current);
      widget.current = null;
    };
  }, [siteKey, action, theme]);

  useEffect(() => {
    if (spent && widget.current) turnstile()?.reset(widget.current);
  }, [spent]);

  return siteKey ? <div ref={box} className="min-h-[65px]" /> : null;
}
