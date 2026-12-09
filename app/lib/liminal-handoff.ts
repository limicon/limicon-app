/**
 * One-click sign-in from Limicon to Liminal Calendar (docs/feature-liminal-calendar.md, LIM-10a).
 * Browsers keep sign-ins apart for each address, so someone signed in on Limicon's address
 * borrows that sign-in on liminalcalendar.com:
 *
 * 1. Liminal's sign-in page links to `/liminal/handoff/start` on Liminal's address, which saves a
 *    random state in a cookie there and goes to Limicon's address.
 * 2. `/liminal/handoff` on Limicon's address, for someone signed in there, saves a one-time code
 *    tied to that state and sends it back to Liminal's address.
 * 3. `/auth/handoff` on Liminal's address checks the code against the state cookie, uses it once,
 *    and signs that account in.
 *
 * Pure rules here; the database and Supabase parts are in liminal-handoff.server.ts.
 */

/** How long a code works. The redirect back takes a moment. */
export const HANDOFF_SECONDS = 60;

/** The cookie on Liminal's address that ties a code to the browser that asked for it. */
export const STATE_COOKIE = "liminal_handoff";

/** A random secret, for a state or a code: 32 bytes as base64url. */
export function newSecret(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** Whether a value looks like `newSecret`'s output, before it's hashed or compared. */
export function isSecret(value: string | null | undefined): value is string {
  return typeof value === "string" && /^[A-Za-z0-9_-]{43}$/.test(value);
}

/** A secret's SHA-256, as hex: what the database keeps instead of the secret. */
export async function hashSecret(secret: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(secret));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

/**
 * Liminal Calendar's own origin, when it's on an address apart from Limicon's: only then is
 * there a sign-in to hand over. Null while Liminal lives at Limicon's address.
 */
export function separateLiminalOrigin(liminalHome: string, appUrl: string): string | null {
  const liminal = new URL(liminalHome).origin;
  return liminal === new URL(appUrl).origin ? null : liminal;
}

/** Whether a request came to Liminal Calendar's own address. */
export function onLiminalOrigin(requestUrl: string, liminalHome: string, appUrl: string): boolean {
  const liminal = separateLiminalOrigin(liminalHome, appUrl);
  return liminal !== null && new URL(requestUrl).origin === liminal;
}

/** Whether a request came to Limicon's own address. */
export function onAppOrigin(requestUrl: string, appUrl: string): boolean {
  return new URL(requestUrl).origin === new URL(appUrl).origin;
}

/** Reads one cookie from a Cookie header. */
export function readCookie(cookieHeader: string | null, name: string): string | null {
  const raw = cookieHeader
    ?.split(";")
    .map((part) => part.trim())
    .find((part) => part.startsWith(`${name}=`))
    ?.slice(name.length + 1);
  if (!raw) return null;
  try {
    return decodeURIComponent(raw);
  } catch {
    return null;
  }
}
