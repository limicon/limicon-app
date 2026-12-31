import { env, waitUntil } from "cloudflare:workers";
import { redirect, type MiddlewareFunction } from "react-router";

import { servicesContext, type Viewer } from "~/context";
import type { Privilege } from "~/lib/admin-roles";
import { cleanEvent } from "~/lib/analytics";
import { recordEvents, type TrackedEvent } from "~/lib/analytics.server";
import { runAdminEventSync } from "~/lib/admin-event-sync.server";
import { getPrivileges } from "~/lib/admin-roles.server";
import { asActor, createDb, type Db } from "~/lib/db.server";
import { googleCalendarConfig, runCalendarSync } from "~/lib/google-calendar.server";
import { liminalHome } from "~/lib/liminal";
import { personalCalendarConfig } from "~/lib/personal-calendar.server";
import type { Membership } from "~/lib/membership";
import { getMembership } from "~/lib/membership.server";
import { sendDuePhoneAlerts } from "~/lib/phone-alerts-send.server";
import { applySecurityHeaders, createNonce } from "~/lib/security-headers";
import { signedInByPassword } from "~/lib/sign-in.server";
import { describeError } from "~/lib/log-error";
import { createSupabaseClient } from "~/lib/supabase.server";

/**
 * Root middleware, and the only app module that reads the Worker's environment: everything else
 * gets what it needs from `servicesContext`. It gives every loader and action the request's
 * Supabase client, the signed-in viewer, a lazily opened database connection and the viewer's
 * membership. On the way out it adds any session cookies Supabase wrote and the security headers
 * (app/lib/security-headers.ts), and after the response is
 * sent it records what the request tracked for Limicon's statistics, syncs Google Calendar with
 * anything a form post changed and sends any phone notifications it queued, then closes the database
 * connection.
 */
export const servicesMiddleware: MiddlewareFunction<Response> = async (
  { request, context },
  next,
) => {
  // Pages report each opening here, so it skips what other form posts do: the tagged transaction and
  // the calendar syncs.
  const isEvents = new URL(request.url).pathname === "/api/events";
  if (isEvents) {
    // Anyone can post here, so each address may only do so often. It's used for this and not kept.
    const limiter = (env as unknown as { EVENTS_LIMIT?: RateLimit }).EVENTS_LIMIT;
    const allowed = await limiter?.limit({ key: request.headers.get("CF-Connecting-IP") ?? "unknown" });
    if (allowed?.success === false) return new Response(null, { status: 429 });
  }

  const cookieHeaders = new Headers();
  const supabase = createSupabaseClient(request, cookieHeaders, {
    url: env.SUPABASE_URL,
    // A key of its own, once set, that isn't in the public code (docs/config-supabase.md → Sign-in key).
    publishableKey: (env as unknown as Record<string, string | undefined>).SUPABASE_SIGN_IN_KEY?.trim() || env.SUPABASE_PUBLISHABLE_KEY,
  });

  // Verifies the session token, refreshing it when it has expired.
  const { data } = await supabase.auth.getClaims();
  const viewer: Viewer = data && !signedInByPassword(data.claims)
    ? { userId: data.claims.sub, email: data.claims.email ?? null, sessionId: data.claims.session_id ?? null }
    : null;

  const nonce = createNonce();
  let sql: Db | undefined;
  // While a signed-in viewer's form post runs, queries go through its transaction instead.
  let tx: Db | undefined;
  const connection = () => (sql ??= createDb(env.HYPERDRIVE.connectionString));
  const db = () => tx ?? connection();
  const tracked: TrackedEvent[] = [];
  let membership: Promise<Membership> | undefined;
  const getMembershipOnce = () => (membership ??= getMembership(db(), viewer?.userId ?? null));
  let privileges: Promise<Set<Privilege>> | undefined;

  context.set(servicesContext, {
    supabase,
    viewer,
    db,
    membership: getMembershipOnce,
    // A deactivated admin keeps their role but may do nothing until reactivated.
    privileges: () =>
      (privileges ??= getMembershipOnce().then((m) =>
        m.isAdmin && viewer ? getPrivileges(db(), viewer.userId) : new Set<Privilege>(),
      )),
    settings: {
      googleSignInEnabled: env.GOOGLE_SIGN_IN_ENABLED === "true",
      scheduleCalendarId: (env as unknown as Record<string, string | undefined>).GOOGLE_CALENDAR_ID?.trim() || null,
      calendarInvites: googleCalendarConfig(env as unknown as Record<string, unknown>) !== null,
      personalCalendar: personalCalendarConfig(env as unknown as Record<string, unknown>),
      anthropicApiKey: (env as unknown as Record<string, string | undefined>).ANTHROPIC_API_KEY?.trim() || null,
      workersAiToken: (env as unknown as Record<string, string | undefined>).WORKERS_AI_TOKEN?.trim() || null,
      stripeSecretKey: (env as unknown as Record<string, string | undefined>).STRIPE_SECRET_KEY?.trim() || null,
      postmarkServerToken: (env as unknown as Record<string, string | undefined>).POSTMARK_SERVER_TOKEN?.trim() || null,
      postmarkInboundAddress: (env as unknown as Record<string, string | undefined>).POSTMARK_INBOUND_ADDRESS?.trim() || null,
      postmarkInboundSecret: (env as unknown as Record<string, string | undefined>).POSTMARK_INBOUND_SECRET?.trim() || null,
      postmarkWebhookSecret: (env as unknown as Record<string, string | undefined>).POSTMARK_WEBHOOK_SECRET?.trim() || null,
      pushKey: (env as unknown as Record<string, string | undefined>).PUSH_KEY?.trim() || null,
      stripeWebhookSecret: (env as unknown as Record<string, string | undefined>).STRIPE_WEBHOOK_SECRET?.trim() || null,
      turnstileSiteKey: (env as unknown as Record<string, string | undefined>).TURNSTILE_SITE_KEY?.trim() || null,
      turnstileSecret: (env as unknown as Record<string, string | undefined>).TURNSTILE_SECRET?.trim() || null,
      liminalUrl: liminalHome((env as unknown as Record<string, string | undefined>).LIMINAL_URL, env.APP_URL),
      appUrl: env.APP_URL,
      supabaseUrl: env.SUPABASE_URL,
      supabaseSecretKey: (env as unknown as Record<string, string | undefined>).SUPABASE_SECRET_KEY?.trim() || null,
    },
    track: (name, props, { route = null, sessionId = null, profileId } = {}) => {
      const event = cleanEvent(name, props, { route, sessionId });
      if (event) tracked.push({ ...event, profileId: profileId ?? viewer?.userId ?? null });
    },
    media: env.MEDIA,
    nonce,
  });

  try {
    // A signed-in viewer's form post runs in one transaction tagged with who sent it, so the
    // change log (supabase/migrations/*_change_log.sql) records them as its actor. So does one from
    // someone registering, who has no account until they've paid.
    const response =
      (viewer || /^\/tickets(\.data)?$/.test(new URL(request.url).pathname)) && !isEvents && request.method !== "GET" && request.method !== "HEAD"
        ? await asActor(connection(), viewer?.userId ?? null, async (t) => {
            tx = t;
            try {
              return await next();
            } finally {
              tx = undefined;
            }
          })
        : await next();
    for (const cookie of cookieHeaders.getSetCookie()) {
      response.headers.append("Set-Cookie", cookie);
    }
    cookieHeaders.forEach((value, key) => {
      if (key.toLowerCase() !== "set-cookie") response.headers.set(key, value);
    });
    applySecurityHeaders(response.headers, { nonce, supabaseUrl: env.SUPABASE_URL, csp: !import.meta.env.DEV });
    // Keeps a test site, shared only by link, out of search results.
    if (env.SEARCH_INDEXING !== "on") response.headers.set("X-Robots-Tag", "noindex, nofollow");
    return response;
  } finally {
    // Form posts may change sessions, RSVPs or the Organizing Team's events, which queue calendar syncs
    // in the database, and most of what people post is news to someone's phone.
    const posted = request.method === "POST" && !isEvents;
    const calendar = posted ? googleCalendarConfig(env as unknown as Record<string, unknown>) : null;
    const pushKey = posted ? (env as unknown as Record<string, string | undefined>).PUSH_KEY?.trim() : null;
    if (calendar || pushKey || tracked.length) {
      const after = connection();
      waitUntil(
        Promise.all([
          tracked.length > 0 &&
            recordEvents(after, tracked, { anonymous: request.headers.get("Sec-GPC") === "1" })
              .catch((error) => console.error({ message: "Recording statistics failed", error: describeError(error) })),
          calendar &&
            runCalendarSync(after, calendar, { maxSessions: 5 })
              .catch((error) => console.error({ message: "Calendar sync failed", error: describeError(error) }))
              .then(() => runAdminEventSync(after, calendar, { maxEvents: 2 }))
              .catch((error) => console.error({ message: "Admin calendar sync failed", error: describeError(error) })),
          pushKey &&
            sendDuePhoneAlerts(after, pushKey).catch((error) => console.error({ message: "Phone alerts failed", error: describeError(error) })),
        ]).finally(() => after.end()),
      );
    } else if (sql) {
      waitUntil(sql.end());
    }
  }
};

/** Route middleware for pages that need a signed-in account: sends visitors to sign in. */
export const requireViewer: MiddlewareFunction<Response> = ({ context }) => {
  if (!context.get(servicesContext).viewer) throw redirect("/sign-in");
};

/**
 * Route middleware for the admin console: visitors go to sign in, and signed-in people without
 * an admin permission get a plain not-found, so the console's pages aren't advertised.
 */
export const requireAdmin: MiddlewareFunction<Response> = async ({ context }) => {
  const services = context.get(servicesContext);
  if (!services.viewer) throw redirect("/sign-in");
  const { isAdmin } = await services.membership();
  if (!isAdmin) throw new Response("Not found", { status: 404 });
};

/**
 * Route middleware for a console page that needs a privilege, or any one of several. Runs after
 * `requireAdmin`, so the viewer is an admin; one whose role lacks the privilege is told so.
 */
export function requirePrivilege(...anyOf: [Privilege, ...Privilege[]]): MiddlewareFunction<Response> {
  return async ({ context }) => {
    const services = context.get(servicesContext);
    if (!services.viewer) throw redirect("/sign-in");
    const held = await services.privileges();
    if (!anyOf.some((privilege) => held.has(privilege))) {
      throw new Response("Your admin role doesn't include this page. Ask an admin who manages roles.", { status: 403 });
    }
  };
}

/**
 * Route middleware for the Members area, its form posts and data included: anyone without access
 * sees why instead, and comp ticket holders finish registering first.
 */
export const requireMembership: MiddlewareFunction<Response> = async ({ context }) => {
  const { status, mustRegister } = await context.get(servicesContext).membership();
  if (status !== "member") throw redirect("/members-only");
  if (mustRegister) throw redirect("/tickets");
};
