/**
 * The events the app records for the Organizing Team's statistics (docs/feature-analytics.md → Event
 * catalogue): what leaves no row in any other table. Each has a schema, and anything a schema
 * doesn't name is dropped before writing, so recording something new takes a change here. Nothing
 * people write or search for, and nobody whose profile or messages were opened, is ever in one.
 */
import { z } from "zod";

import { EXPERIENCES } from "~/lib/experience";
import { FEEDBACK_KIND_LIST } from "~/lib/feedback";
import { ARRIVALS, WIDTHS } from "~/lib/page-view";
import { SESSION_TYPES } from "~/lib/session-form";
import { isUuid } from "~/lib/uuid";

const width = z.enum(WIDTHS);
const view = z.enum(EXPERIENCES);
/** A form's field keys, never what was typed. Questions admins added count together as `added`. */
const fields = z.array(z.string().regex(/^[A-Za-z][\w.-]{0,59}$/)).max(40);

const EVENTS = {
  /** `view` is the look on screen in the Members area, which on a phone is never Immersive. `form` is which form about a session it is. */
  page_viewed: z.object({ width, view: view.optional(), from: z.enum(ARRIVALS).optional(), form: z.enum(FEEDBACK_KIND_LIST).optional() }),
  experience_chosen: z.object({ width, view }),
  checkout_cancelled: z.object({}),
  schedule_filtered: z.object({
    view: z.enum(["all", "mine", "hosting"]),
    layout: z.enum(["list", "3day", "month"]),
    filters: z.array(z.enum(["search", "type", "past"])).max(3),
    type: z.enum(SESSION_TYPES.map((t) => t.value)).optional(),
  }),
  calendar_subscribe_opened: z.object({}),
  calendar_subscribe_chosen: z.object({ kind: z.enum(["google", "webcal", "copy"]) }),
  search_empty: z.object({ where: z.enum(["schedule", "community", "content"]) }),
  sign_in_requested: z.object({ method: z.enum(["email", "google"]), ok: z.boolean() }),
  sign_in_failed: z.object({ reason: z.enum(["no_code", "rejected"]) }),
  signed_in: z.object({}),
  form_rejected: z.object({ form: z.enum(["registration", "session", "profile", "host", "harvest", "content"]), fields }),
  checkout_failed: z.object({ tier: z.number().int().nullable() }),
  member_search: z.object({ source: z.enum(["ai", "words", "failed"]), results: z.number().int().min(0), seconds: z.number().min(0) }),
};

export type EventName = keyof typeof EVENTS;
export type EventProps = { [Name in EventName]: z.infer<(typeof EVENTS)[Name]> };

/** Events the browser may send. The rest come only from the server. */
const BROWSER_EVENTS = [
  "page_viewed", "experience_chosen", "checkout_cancelled", "schedule_filtered", "calendar_subscribe_opened", "calendar_subscribe_chosen", "search_empty",
] as const satisfies EventName[];
export type BrowserEventName = (typeof BROWSER_EVENTS)[number];

/** Steps before an account, counted without saying whose they are, even for someone signed in. */
const WITHOUT_IDENTITY: EventName[] = ["sign_in_requested", "sign_in_failed"];
export const hasIdentity = (name: EventName) => !WITHOUT_IDENTITY.includes(name);

/**
 * The pages whose openings are recorded, by their route's pattern. Left out: the console, whose work
 * belongs to the contribution log, and Liminal Calendar, a site of its own.
 */
export const PAGE_ROUTES = [
  "/", "/sign-in", "/tickets", "/members-only", "/faq", "/accessibility", "/privacy", "/conduct", "/policies/:slug", "/:slug",
  "/members", "/members/updates", "/members/updates/new", "/members/updates/:postId/edit",
  "/members/schedule", "/members/schedule/:sessionId",
  "/members/community", "/members/chats", "/members/chats/groups/:chatId", "/members/chats/:profileId",
  "/members/people", "/members/people/matches", "/members/people/map", "/members/people/:profileId",
  "/members/profile", "/members/settings", "/members/accessibility", "/members/content",
  "/members/feedback/:kind", "/members/feedback/:kind/:sessionId", "/members/feedback/:kind/:sessionId/view",
  "/members/incident", "/members/co-creation", "/members/forms/:slug", "/members/stitchfest", "/members/stitchfest/apply",
  "/members/host", "/members/host/guidelines", "/members/host/new", "/members/host/:sessionId",
];

export type RecordedEvent = { name: EventName; route: string | null; sessionId: string | null; props: Record<string, unknown> };

/** An event as it may be written, or null when it isn't one the catalogue knows. */
export function cleanEvent(name: string, props: unknown, about: { route?: unknown; sessionId?: unknown } = {}): RecordedEvent | null {
  if (!Object.hasOwn(EVENTS, name)) return null;
  const parsed = EVENTS[name as EventName].safeParse(props ?? {});
  if (!parsed.success) return null;
  const route = typeof about.route === "string" ? about.route : null;
  if (route !== null && !PAGE_ROUTES.includes(route)) return null;
  if (name === "page_viewed" && route === null) return null;
  return { name: name as EventName, route, sessionId: isUuid(about.sessionId) ? (about.sessionId as string) : null, props: parsed.data };
}

/** What a browser posted to /api/events, or null when it isn't something a browser may send. */
export function readBrowserEvent(body: string): RecordedEvent | null {
  let posted: unknown;
  try {
    posted = JSON.parse(body);
  } catch {
    return null;
  }
  if (!posted || typeof posted !== "object") return null;
  const { name, route, session, props } = posted as Record<string, unknown>;
  if (!BROWSER_EVENTS.includes(name as BrowserEventName)) return null;
  // Only a page about a session says which one.
  const sessionId = typeof route === "string" && route.includes(":sessionId") ? session : null;
  return cleanEvent(name as string, props, { route: route ?? undefined, sessionId });
}

/** The fields a form was refused for, with questions admins added counted together. */
export function refusedFields(errors: Record<string, unknown>, addedErrors: Record<string, unknown> = {}): string[] {
  const added = Object.keys(addedErrors);
  const builtIn = Object.keys(errors).filter((key) => errors[key] && !added.includes(key) && /^[A-Za-z][\w.-]{0,59}$/.test(key));
  return [...builtIn, ...(added.length ? ["added"] : [])].slice(0, 40);
}
