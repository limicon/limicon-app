/**
 * What the browser says about a page it opened (docs/feature-analytics.md → Event catalogue). Kept
 * apart from the catalogue's schemas so they stay out of the pages' code.
 */

/**
 * How wide the screen is. `small` is exactly the screens that aren't offered Immersive
 * (experience.ts → PHONE_QUERY), so views can be compared fairly: phones apart from computers.
 */
export const WIDTHS = ["small", "medium", "large"] as const;
export type Width = (typeof WIDTHS)[number];

export const widthOf = (phone: boolean, pixels: number): Width => (phone ? "small" : pixels <= 1024 ? "medium" : "large");

export const ARRIVALS = ["search", "social", "email", "limicon", "other"] as const;
export type Arrival = (typeof ARRIVALS)[number];

const SITES: [Arrival, RegExp][] = [
  // Before search, since Gmail and Yahoo Mail share their search engines' domains.
  ["email", /^(mail|outlook|webmail)\.|(^|\.)(mailchi\.mp|proton\.me|fastmail\.com)$/],
  ["limicon", /(^|\.)limicon\.org$/],
  ["search", /(^|\.)(google\.[a-z.]+|bing\.com|duckduckgo\.com|ecosia\.org|yahoo\.com|startpage\.com|qwant\.com|search\.brave\.com|kagi\.com|yandex\.[a-z]+|baidu\.com)$/],
  ["social", /(^|\.)(facebook\.com|instagram\.com|threads\.(net|com)|twitter\.com|x\.com|t\.co|linkedin\.com|lnkd\.in|reddit\.com|youtube\.com|youtu\.be|tiktok\.com|bsky\.app|pinterest\.[a-z.]+|discord\.com|t\.me|whatsapp\.com)$/],
];

/** Which kind of place a visitor came from, from the page's referrer. The address itself isn't kept. */
export function arrivedFrom(referrer: string, host: string): Arrival {
  let from: URL;
  try {
    from = new URL(referrer);
  } catch {
    return "other";
  }
  if (from.host === host) return "limicon";
  // Signing in with Google comes back from here, which isn't a search.
  if (from.hostname === "accounts.google.com") return "other";
  return SITES.find(([, sites]) => sites.test(from.hostname))?.[0] ?? "other";
}

/**
 * A page's route pattern, such as /members/people/:profileId, from its address and route params, so
 * what's sent never says whose page it was.
 */
export function routePattern(pathname: string, params: Record<string, string | undefined>): string {
  const segments = pathname.split("/").filter(Boolean).map((segment) => {
    try {
      return decodeURIComponent(segment);
    } catch {
      return segment;
    }
  });
  // From the end, since a param's value can match an earlier fixed part of the address.
  for (const [name, value] of Object.entries(params).reverse()) {
    const at = value === undefined ? -1 : segments.lastIndexOf(value);
    if (at >= 0) segments[at] = `:${name}`;
  }
  return `/${segments.join("/")}`;
}
