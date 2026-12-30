/**
 * Where someone goes after signing in, when they were on their way somewhere: a Liminal Calendar
 * page, a session's Join link, the Incident Report form or the app on their phone. The sign-in pages remember it in cookies, and an emailed link
 * carries it too, since the link may be opened on a device without them.
 */
import { JOIN_RETURN_COOKIE, joinPath, joinReturnCookie, joinSessionId, readJoinReturnCookie } from "~/lib/attendance";
import { liminalReturnPath, readReturnCookie, RETURN_COOKIE } from "~/lib/liminal";

/** Where the LIMICON app on a phone starts (app/routes/app.ts), and coming back there after signing in. */
export const APP_PATH = "/app";
export const APP_SIGN_IN = "/sign-in?app";
export const APP_RETURN = "app";

export const INCIDENT_PATH = "/members/incident";

/** Goes to the Incident Report form, through sign-in for someone signed out. */
export const INCIDENT_SIGN_IN = "/sign-in?incident";

/** The Join link cookie's value for the Incident Report form, in place of a session id. */
export const INCIDENT_RETURN = "incident";

/**
 * A page signing in may go on to, or null for anything else. The callback checks every value with
 * this, because anyone can write one: links are editable, and Supabase emails a link to any
 * address on the site for whoever asks with the app's public key.
 */
export function allowedReturn(value: unknown): string | null {
  if (typeof value !== "string") return null;
  if (value === INCIDENT_PATH || value === APP_PATH) return value;
  const join = joinSessionId(/^\/members\/schedule\/([^/]+)\/join$/.exec(value)?.[1]);
  return join ? joinPath(join) : liminalReturnPath(value);
}

/** The page a request's cookies say to go to after signing in, or null for the usual landing. */
export function returnPath(cookieHeader: string | null): string | null {
  const liminal = readReturnCookie(cookieHeader);
  if (liminal) return liminal;
  const remembers = (what: string) => cookieHeader?.split(";").some((part) => part.trim() === `${JOIN_RETURN_COOKIE}=${what}`);
  if (remembers(INCIDENT_RETURN)) return INCIDENT_PATH;
  if (remembers(APP_RETURN)) return APP_PATH;
  const join = readJoinReturnCookie(cookieHeader);
  return join && joinPath(join);
}

/**
 * Where an emailed link returns: the callback, carrying the page to go on to. `next` is always
 * there, even empty, because the email's template adds the token after it with `&`
 * (supabase/templates/sign-in.html).
 */
export function emailCallbackUrl(requestUrl: string, returnTo: string | null): string {
  return `${new URL("/auth/callback", requestUrl)}?next=${allowedReturn(returnTo) ?? ""}`;
}

/** The Set-Cookie values that forget the page, once signing in is finished. */
export const CLEAR_RETURN_COOKIES = [
  `${RETURN_COOKIE}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Lax`,
  joinReturnCookie(null),
];
