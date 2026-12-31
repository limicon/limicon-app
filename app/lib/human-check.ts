/** The checkbox that tells people from bots, Cloudflare Turnstile, on forms anyone can send (docs/strategy-security.md → How access works). */

/** Where its script and box come from, for the content security policy. */
export const HUMAN_CHECK_ORIGIN = "https://challenges.cloudflare.com";

/** The form field its answer arrives in. */
export const HUMAN_CHECK_FIELD = "cf-turnstile-response";

/** The forms that have it. Cloudflare ties each answer to one, so it can't be used on another. */
export type HumanCheckAction = "contact" | "mailing-list";

export const NOT_HUMAN = "Please tick the box that says you're human, then try again.";
