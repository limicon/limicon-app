/**
 * Where someone goes after signing in, when they were on their way somewhere: a Liminal Calendar
 * page or a session's Join link. The sign-in pages remember it in cookies, and an emailed link
 * carries it too, since the link may be opened on a device without them.
 */
import { joinPath, joinReturnCookie, joinSessionId, readJoinReturnCookie } from "~/lib/attendance";
import { liminalReturnPath, readReturnCookie, RETURN_COOKIE } from "~/lib/liminal";

/**
 * A page signing in may go on to, or null for anything else. The callback checks every value with
 * this, because anyone can write one: links are editable, and Supabase emails a link to any
 * address on the site for whoever asks with the app's public key.
 */
export function allowedReturn(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const join = joinSessionId(/^\/members\/schedule\/([^/]+)\/join$/.exec(value)?.[1]);
  return join ? joinPath(join) : liminalReturnPath(value);
}

/** The page a request's cookies say to go to after signing in, or null for the usual landing. */
export function returnPath(cookieHeader: string | null): string | null {
  const liminal = readReturnCookie(cookieHeader);
  if (liminal) return liminal;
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
