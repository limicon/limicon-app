/** What the policies' pages and the server share. The database side is site-documents.server.ts. */

/**
 * The documents with fixed addresses and text that ships with the app: the policies registrants
 * agree to, and the guidelines hosts do.
 */
export const BUILT_IN_POLICIES = ["privacy", "conduct", "host-guidelines"] as const;
export type BuiltInPolicy = (typeof BUILT_IN_POLICIES)[number];

export const POLICY_TITLE_MAX = 120;

export function isBuiltInPolicy(slug: string): slug is BuiltInPolicy {
  return (BUILT_IN_POLICIES as readonly string[]).includes(slug);
}

/** The built-in documents only members can open, which the public site doesn't list. */
export const MEMBERS_ONLY_POLICIES: readonly string[] = ["host-guidelines"];

/**
 * A policy's address. Policies admins add sit under /policies/, so they never take the
 * address of a page from the website builder.
 */
export function policyPath(slug: string) {
  if (slug === "host-guidelines") return "/members/host/guidelines";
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
