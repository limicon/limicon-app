/**
 * Everything listed under Forms in the console, on its page and in the menu: the forms that came
 * with the app, the ones admins made, and Reported posts (docs/feature-admin-console.md → Forms).
 */
import type { BadgeCounts } from "./admin-badges";
import type { Privilege } from "./admin-roles";
import { customFormAdminPath } from "./custom-forms";
import { FORMS, type FormId } from "./form-wording";
import { STITCHFEST_APPLICATIONS_PATH } from "./stitchfest";

/** Reported posts has no form of its own: members report with a post's or comment's own menu. */
export const REPORTED_POSTS = "reported-posts";

type Submissions = {
  /** Where what people sent is read. */
  to: string;
  /** The privileges that open it, any one of them. */
  needs: readonly Privilege[];
  /** Its number, and what the number counts. */
  badge?: { count: keyof BadgeCounts; words: string };
};

const SUBMISSIONS: Record<FormId | typeof REPORTED_POSTS, Submissions> = {
  // Hosted sessions are this form's submissions. Their badge is beside Sessions.
  "host-session": { to: "/admin/sessions", needs: ["admin"] },
  "host-feedback": { to: "/admin/forms/submissions/host", needs: ["admin"], badge: { count: "host", words: "new" } },
  harvest: { to: "/admin/forms/submissions/harvest", needs: ["admin"], badge: { count: "harvest", words: "new" } },
  "session-content": { to: "/admin/forms/submissions/content", needs: ["admin"], badge: { count: "content", words: "new" } },
  incident: { to: "/admin/incidents", needs: ["admin"], badge: { count: "incidents", words: "to address" } },
  stitchfest: { to: STITCHFEST_APPLICATIONS_PATH, needs: ["settings"], badge: { count: "stitchfest", words: "to approve" } },
  "co-creation": { to: "/admin/co-creation", needs: ["admin"], badge: { count: "co_creation", words: "to bring up" } },
  // Its letters are threads in the team inbox, whose badge is beside Emails.
  contact: { to: `/admin/inbox?all=1&q=${encodeURIComponent("Contact Form:")}`, needs: ["inbox"] },
  [REPORTED_POSTS]: { to: "/admin/reports", needs: ["admin"], badge: { count: "reports", words: "to address" } },
};

export type FormEntry = Submissions & {
  /** A built-in form's id, `REPORTED_POSTS`, or an added form's slug with `custom:` before it. */
  key: string;
  title: string;
  /** Whether the viewer may open what people sent. */
  opens: boolean;
};

/** The forms someone sees under Forms, in alphabetical order. */
export function formEntries(privileges: ReadonlySet<string>, custom: readonly { slug: string; title: string }[]): FormEntry[] {
  const entries = [
    ...(Object.keys(FORMS) as FormId[]).map((id) => ({ key: id as string, title: FORMS[id].title, ...SUBMISSIONS[id] })),
    { key: REPORTED_POSTS as string, title: "Reported posts", ...SUBMISSIONS[REPORTED_POSTS] },
    ...custom.map((form) => ({ key: `custom:${form.slug}`, title: form.title, to: customFormAdminPath(form.slug, "responses"), needs: ["settings"] as const })),
  ];
  return entries
    .map((entry) => ({ ...entry, opens: entry.needs.some((need) => privileges.has(need)) }))
    .filter((entry) => entry.opens || entry.key !== REPORTED_POSTS)
    .sort((a, b) => a.title.localeCompare(b.title, "en", { sensitivity: "base", numeric: true }));
}
