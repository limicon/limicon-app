/** What the policies' pages and the server share. The database side is site-documents.server.ts. */

/** The policies registrants agree to, which have fixed addresses and text that ships with the app. */
export const BUILT_IN_POLICIES = ["privacy", "conduct"] as const;
export type BuiltInPolicy = (typeof BUILT_IN_POLICIES)[number];

export const POLICY_TITLE_MAX = 120;

export function isBuiltInPolicy(slug: string): slug is BuiltInPolicy {
  return (BUILT_IN_POLICIES as readonly string[]).includes(slug);
}

/**
 * A policy's public address. Policies admins add sit under /policies/, so they never take the
 * address of a page from the website builder.
 */
export function policyPath(slug: string) {
  return isBuiltInPolicy(slug) ? `/${slug}` : `/policies/${slug}`;
}

/**
 * The end of a new policy's address, from its title: "Refund Policy" → `refund-policy`. The
 * table needs it to start with a letter and stay within 40 characters; `attempt` above 1 adds a
 * number, for a title already used.
 */
export function policySlug(title: string, attempt = 1) {
  return titleSlug(title, "policy", attempt);
}

/**
 * An address ending from a title: lowercase words joined by hyphens, starting with a letter
 * (`fallback-` goes first when it wouldn't) and at most 40 characters. `attempt` above 1 adds a
 * number, for a title already used.
 */
export function titleSlug(title: string, fallback: string, attempt = 1) {
  const ending = attempt > 1 ? `-${attempt}` : "";
  const words = title
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  const base = /^[a-z]/.test(words) ? words : `${fallback}-${words}`;
  return base.slice(0, 40 - ending.length).replace(/-+$/, "") + ending;
}
