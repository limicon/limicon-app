import { createContext } from "react-router";

import type { Privilege } from "~/lib/admin-roles";
import type { EventName, EventProps } from "~/lib/analytics";
import type { Db } from "~/lib/db.server";
import type { Membership } from "~/lib/membership";
import type { PersonalCalendarConfig } from "~/lib/personal-calendar.server";
import type { SupabaseClient } from "~/lib/supabase.server";

/** The signed-in member, or null for a visitor, and which of their sign-ins this is. Set by the root middleware. */
export type Viewer = { userId: string; email: string | null; sessionId: string | null } | null;

export type RequestServices = {
  supabase: SupabaseClient;
  viewer: Viewer;
  /** Opens the request's database connection on first use. */
  db: () => Db;
  /** The viewer's access to the Members area, looked up once per request on first use. */
  membership: () => Promise<Membership>;
  /** What the viewer may do in the admin console, from their role; empty for everyone else. */
  privileges: () => Promise<Set<Privilege>>;
  settings: {
    googleSignInEnabled: boolean;
    /** The public Limicon Schedule Google calendar members can subscribe to, once it's set up. */
    scheduleCalendarId: string | null;
    /** Whether RSVPing sends a Google Calendar invite: the calendar sync is fully set up. */
    calendarInvites: boolean;
    /** The Google client admins connect their own calendars through (app/lib/personal-calendar.server.ts), once set. */
    personalCalendar: PersonalCalendarConfig | null;
    /** The Claude API key for matching members to a search (app/lib/member-match.server.ts), once set. */
    anthropicApiKey: string | null;
    /** A Cloudflare API token that runs Workers AI, for My matches' profile vectors (app/lib/member-matching.server.ts), once set. */
    workersAiToken: string | null;
    /** Stripe's secret key for Checkout (app/lib/stripe.server.ts), once set; ticket sales wait for it. */
    stripeSecretKey: string | null;
    /** Postmark's server token for the app's own email (app/lib/postmark.server.ts), once set. */
    postmarkServerToken: string | null;
    /**
     * Postmark's inbound address for the team inbox, such as abc123@inbound.postmarkapp.com, once
     * set: replies to the inbox's emails come back through it (docs/config-postmark.md).
     */
    postmarkInboundAddress: string | null;
    /** The password Postmark's inbound webhook sends to /postmark/inbound, once set. */
    postmarkInboundSecret: string | null;
    /** The password Postmark's tracking webhooks send to /postmark/events, once set. */
    postmarkWebhookSecret: string | null;
    /** The key that signs phone alerts (app/lib/web-push.server.ts), once set. */
    pushKey: string | null;
    /** The signing secret of the Stripe webhook endpoint at /stripe/webhook, once set. */
    stripeWebhookSecret: string | null;
    /** The two keys of the human check on public forms (app/lib/human-check.server.ts), which shows once both are set. The first is public. */
    turnstileSiteKey: string | null;
    turnstileSecret: string | null;
    /** Liminal Calendar's address, for the links between it and Limicon (docs/feature-liminal-calendar.md). */
    liminalUrl: string;
    /** Limicon's own address (`APP_URL`), for links from Liminal Calendar back to Limicon. */
    appUrl: string;
    /**
     * Supabase's secret key, once set: only for one-click sign-in to Liminal Calendar
     * (app/lib/liminal-handoff.server.ts). It can act as any account, so nothing else uses it.
     */
    supabaseSecretKey: string | null;
    /** Supabase's API address, for the client the secret key opens. */
    supabaseUrl: string;
  };
  /**
   * Records something the viewer did that leaves no row of its own, once the response has gone
   * (docs/feature-analytics.md). Call it before throwing: a refused or rolled-back form post keeps
   * its events. `profileId` is for someone who has only just signed in.
   */
  track: <Name extends EventName>(name: Name, props: EventProps[Name], about?: { route?: string | null; sessionId?: string | null; profileId?: string }) => void;
  /** The bucket holding uploaded images and files, served at /media/<key>. */
  media: R2Bucket;
  /** This response's CSP nonce, for the inline scripts in the page (app/lib/security-headers.ts). */
  nonce: string;
};

export const servicesContext = createContext<RequestServices>();
