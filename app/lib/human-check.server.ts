import type { RequestServices } from "~/context";
import { HUMAN_CHECK_FIELD, HUMAN_CHECK_ORIGIN, type HumanCheckAction } from "~/lib/human-check";
import { describeError } from "~/lib/log-error";

/** The site key pages show the check with, or null until both of its keys are set. */
export function humanCheckKey(settings: RequestServices["settings"]): string | null {
  return settings.turnstileSecret ? settings.turnstileSiteKey : null;
}

/**
 * Whether a form came with a good answer to the check. Each answer works once. True while the keys
 * aren't set; when Cloudflare can't be asked, false.
 */
export async function passesHumanCheck(settings: RequestServices["settings"], request: Request, form: FormData, action: HumanCheckAction): Promise<boolean> {
  if (!humanCheckKey(settings)) return true;
  const response = form.get(HUMAN_CHECK_FIELD);
  if (typeof response !== "string" || !response || response.length > 2048) return false;
  const ip = request.headers.get("CF-Connecting-IP");
  try {
    const answer = await fetch(`${HUMAN_CHECK_ORIGIN}/turnstile/v0/siteverify`, {
      method: "POST",
      body: new URLSearchParams({ secret: settings.turnstileSecret!, response, ...(ip ? { remoteip: ip } : {}) }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!answer.ok) throw new Error(`Turnstile answered ${answer.status}`);
    const result = (await answer.json()) as { success?: boolean; action?: string; hostname?: string };
    return result.success === true && result.action === action && result.hostname === new URL(request.url).hostname;
  } catch (error) {
    console.error({ message: "Human check failed", error: describeError(error) });
    return false;
  }
}
