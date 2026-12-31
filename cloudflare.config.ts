import { bindings, defineConfig, triggers } from "cf/config";

/**
 * Cloudflare Worker configuration.
 * https://developers.cloudflare.com/cf/projects/cloudflare-config/
 *
 * Only a build in `hosted` mode (`npm run build:hosted`, for deploys) gets the hosted Supabase's
 * address. Every other build takes its address from `.dev.vars` and has none without it, so a
 * local run or test can't reach the hosted accounts and email by mistake. `cf deploy --mode hosted`
 * refuses a build made in any other mode.
 */
export default defineConfig(({ mode }) => {
  const hosted = mode === "hosted";
  // A public setting. A hosted build carries the value written here. `.dev.vars` can fill only
  // bindings declared as secrets, so every other build declares the setting as one.
  const setting = (value: string) => (hosted ? bindings.text(value) : bindings.secret());
  // An optional value that only local runs read here, also from `.dev.vars`.
  const local = !hosted && bindings.secret();

  return {
    // The Limicon Cloudflare account, so deploys can't land in anyone's personal account.
    accountId: "6db426201c07f3bf300a732d251ebbc8",
    worker: {
      // Only a hosted build has the live Worker's name, so deploying any other by mistake can't
      // replace the site.
      name: hosted ? "limicon-app" : "limicon-app-local",
      compatibilityDate: "2026-11-10",
      // postgres.js needs Node's net, tls and crypto APIs.
      compatibilityFlags: ["nodejs_compat"],
      entrypoint: "./workers/app.ts",
      // Run next to the Supabase database in North Virginia, so each page pays one long round trip
      // to the visitor instead of one per query. Static files are still served from the nearest
      // data centre.
      placement: { mode: "targeted", region: "aws:us-east-1" },
      // Without this, every past version stays open at an address of its own, running old code on the
      // live database and secrets (docs/config-cloudflare.md).
      previewUrls: false,
      // Query strings stay out of the logs: some hold one-time sign-in codes or what someone searched.
      observability: { enabled: true, redactQueryString: true },
      // Every minute, the app's background work (`scheduled` in workers/app.ts). Once a day, in
      // Toronto's early morning, Limicon's statistics (docs/feature-analytics.md).
      triggers: [triggers.scheduled({ schedule: "* * * * *" }), triggers.scheduled({ schedule: "20 9 * * *" })],
      env: {
        HYPERDRIVE: bindings.hyperdrive({
          // `limicon-db`, which reaches Supabase through its session pooler: the direct
          // connection is IPv6-only, and Hyperdrive can't reach it.
          id: "25f8578782384c258d7614e1a7d3ffdf",
          // The local Supabase database from `npm run db:start`.
          dev: { connectionString: "postgresql://postgres:postgres@127.0.0.1:54372/postgres" },
        }),
        // Images and files admins upload, such as the event image and attachments in rich text.
        // Served by the app at /media/<key>. Locally, the bucket is kept on disk under .cloudflare.
        MEDIA: bindings.r2({ name: "limicon-media" }),
        // How often one address may report page views to /api/events, which anyone can post to. High
        // enough for many members sharing a venue's connection.
        EVENTS_LIMIT: bindings.rateLimit({ namespace: "2701", simple: { limit: 600, period: 60 } }),
        // The Supabase project, for sign-in. Both hosted values are public.
        SUPABASE_URL: setting("https://kgvkzvocadtlbntpmutq.supabase.co"),
        SUPABASE_PUBLISHABLE_KEY: setting("sb_publishable_E7ge_wNZO9PsY12pjYEl9Q_YMUN4bdA"),
        GOOGLE_SIGN_IN_ENABLED: setting("true"),
        // "on" lets search engines list the site. Off while it's a test site shared by link;
        // switch it on when limicon.org points here.
        SEARCH_INDEXING: setting("off"),
        // The app's address, for links to session pages in Google Calendar events.
        APP_URL: bindings.text(hosted ? "https://limicon-app.limicon.workers.dev" : "http://localhost:5173"),
        // team@limicon.org's Google calendars, from `npm run calendar:connect`
        // (docs/feature-calendaring.md → Google Calendar): the public Limicon Schedule calendar
        // members subscribe to, and the one holding members' RSVP invites. The sync also needs the
        // Worker secrets GOOGLE_CALENDAR_CLIENT_ID, GOOGLE_CALENDAR_CLIENT_SECRET and
        // GOOGLE_CALENDAR_REFRESH_TOKEN, and does nothing until all are set.
        GOOGLE_CALENDAR_ID: bindings.text("c_9b02ec3ea874091606686ec19f7d43b841cbc201e75fdf3e46c1925809c1c759@group.calendar.google.com"),
        GOOGLE_INVITES_CALENDAR_ID: bindings.text("c_5b25430e0d5dd5a6e8ef1b4f0c400e75572afb582fd43b6750df78a6491a471d@group.calendar.google.com"),
        // Liminal Calendar's public calendar of year-round sessions, from the same script; empty
        // leaves it out of the sync (docs/feature-liminal-calendar.md, LIM-17).
        GOOGLE_LIMINAL_CALENDAR_ID: bindings.text(""),
        // Optional. The hosted app has the ones it uses as Worker secrets, which a deploy keeps.
        ANTHROPIC_API_KEY: local,
        GOOGLE_PERSONAL_CALENDAR_CLIENT_ID: local,
        GOOGLE_PERSONAL_CALENDAR_CLIENT_SECRET: local,
        LIMINAL_URL: local,
        POSTMARK_INBOUND_ADDRESS: local,
        POSTMARK_INBOUND_SECRET: local,
        POSTMARK_SERVER_TOKEN: local,
        POSTMARK_WEBHOOK_SECRET: local,
        PUSH_KEY: local,
        STRIPE_SECRET_KEY: local,
        STRIPE_WEBHOOK_SECRET: local,
        SUPABASE_SECRET_KEY: local,
        SUPABASE_SIGN_IN_KEY: local,
        TURNSTILE_SECRET: local,
        TURNSTILE_SITE_KEY: local,
        WORKERS_AI_TOKEN: local,
      },
    },
  };
});
