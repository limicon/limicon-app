import { type RouteConfig, index, layout, prefix, route } from "@react-router/dev/routes";

export default [
  // The public website: pages admins build, sign-in and registration, and one Members link in
  // its menu.
  layout("routes/public/layout.tsx", [
    index("routes/public/home.tsx"),
    route("sign-in", "routes/public/sign-in.tsx"),
    route("tickets", "routes/public/tickets.tsx"),
    route("members-only", "routes/public/members-only.tsx"),
    route("faq", "routes/public/faq.tsx"),
    route("accessibility", "routes/public/accessibility.tsx"),
    route("privacy", "routes/public/privacy.tsx"),
    route("conduct", "routes/public/conduct.tsx"),
    // The footer's Contact us form posts here.
    route("contact", "routes/public/contact.ts"),
    // The home page's Join the Mailing List box posts here.
    route("mailing-list", "routes/public/mailing-list.ts"),
    // Policies admins add in the console.
    route("policies/:slug", "routes/public/policy.tsx"),
    // Pages admins add in the website builder. Every fixed address above wins over this one.
    route(":slug", "routes/public/page.tsx"),
  ]),

  // The Members area: a site of its own, open only to ticket holders and admins.
  ...prefix("members", [
    // A session's Join link, outside the layout so signing in comes back to it.
    route("schedule/:sessionId/join", "routes/members/schedule-join.ts"),
    layout("routes/members/layout.tsx", [
      index("routes/members/home.tsx"),
      route("updates", "routes/members/updates.tsx"),
      route("updates/new", "routes/members/updates-new.tsx"),
      route("updates/templates", "routes/members/updates-templates.ts"),
      route("updates/:postId/edit", "routes/members/updates-edit.tsx"),
      route("schedule", "routes/members/schedule.tsx"),
      route("schedule/version", "routes/members/schedule-version.ts"),
      route("schedule/:sessionId", "routes/members/schedule-session.tsx"),
      route("schedule/:sessionId/rsvps", "routes/members/schedule-rsvps.ts"),
      route("community", "routes/members/community.tsx"),
      route("community/mentions", "routes/members/community-mentions.ts"),
      route("community/reactions", "routes/members/community-reactions.ts"),
      route("alerts", "routes/members/alerts.ts"),
      route("tour", "routes/members/tour.ts"),
      route("experience", "routes/members/experience.ts"),
      route("dashboard", "routes/members/dashboard.ts"),
      // The dashboard's Co-Creation Meeting Input pop-up posts here.
      route("co-creation", "routes/members/co-creation.tsx"),
      route("chats", "routes/members/chats.tsx"),
      route("chats/people", "routes/members/chat-people.ts"),
      route("chats/reactions", "routes/members/chat-reactions.ts"),
      route("chats/pictures/:key?", "routes/members/chat-pictures.ts"),
      route("chats/groups/:chatId", "routes/members/chat-group.tsx"),
      route("chats/:profileId", "routes/members/chat.tsx"),
      route("people", "routes/members/people.tsx"),
      // The Members page's three tabs: Members (people), Network map and My matches.
      route("people/matches", "routes/members/people-matches.tsx"),
      route("people/matches/data", "routes/members/people-matches-data.ts"),
      route("people/matches/changes", "routes/members/people-matches-changes.ts"),
      route("people/map", "routes/members/people-map.tsx"),
      route("people/:profileId", "routes/members/profile.tsx"),
      route("profile", "routes/members/profile-edit.tsx"),
      route("music/:key?", "routes/members/profile-music.ts"),
      route("settings", "routes/members/settings.tsx"),
      route("accessibility", "routes/members/accessibility.tsx"),
      route("content", "routes/members/content.tsx"),
      route("content/upload", "routes/members/content-upload.ts"),
      route("content/progress", "routes/members/content-progress.ts"),
      route("content/files/:key", "routes/members/content-file.ts"),
      route("feedback/voice/:key?", "routes/members/feedback-voice.ts"),
      route("feedback/:kind", "routes/members/feedback.tsx"),
      route("feedback/:kind/:sessionId", "routes/members/feedback-form.tsx"),
      route("feedback/:kind/:sessionId/view", "routes/members/feedback-view.tsx"),
      route("incident", "routes/members/incident.tsx"),
      route("forms/:slug", "routes/members/custom-form.tsx"),
      route("stitchfest", "routes/members/stitchfest.tsx"),
      route("stitchfest/apply", "routes/members/stitchfest-apply.tsx"),
      route("host", "routes/members/host.tsx"),
      route("host/guidelines", "routes/members/host-guidelines.tsx"),
      route("host/new", "routes/members/host-new.tsx"),
      route("host/people", "routes/members/host-people.ts"),
      route("host/overlaps", "routes/members/host-overlaps.ts"),
      route("host/:sessionId", "routes/members/host-edit.tsx"),
    ]),
  ]),

  // Liminal Calendar: the year-round calendar, a site of its own with its own roles
  // (docs/feature-liminal-calendar.md). Guests can browse it.
  ...prefix("liminal", [
    route("handoff/start", "routes/liminal/handoff-start.ts"),
    route("handoff", "routes/liminal/handoff.ts"),
    layout("routes/liminal/layout.tsx", [
      index("routes/liminal/calendar.tsx"),
      route("events/:sessionId", "routes/liminal/event.tsx"),
      route("about", "routes/liminal/about.tsx"),
      route("sign-in", "routes/liminal/sign-in.tsx"),
      route("host", "routes/liminal/host.tsx"),
      route("host/new", "routes/liminal/host-new.tsx"),
      route("host/people", "routes/liminal/host-people.ts"),
      route("host/:sessionId", "routes/liminal/host-edit.tsx"),
      route("members", "routes/liminal/members.tsx"),
    ]),
  ]),

  // The admin console: open only to people with an admin permission.
  ...prefix("admin", [
    layout("routes/admin/layout.tsx", [
      index("routes/admin/overview.tsx"),
      // What people use and where they stop (docs/feature-analytics.md).
      route("insights", "routes/admin/insights-layout.tsx", [
        index("routes/admin/insights.ts"),
        route("summary", "routes/admin/insights-summary.tsx"),
        route("features", "routes/admin/insights-features.tsx"),
        route("registration", "routes/admin/insights-registration.tsx"),
        route("sessions", "routes/admin/insights-sessions.tsx"),
        route("community", "routes/admin/insights-community.tsx"),
        route("forms", "routes/admin/insights-forms.tsx"),
      ]),
      route("schedule", "routes/admin/schedule.tsx"),
      route("schedule/busy", "routes/admin/schedule-busy.ts"),
      route("schedule/mine", "routes/admin/schedule-mine.ts"),
      route("schedule/google", "routes/admin/schedule-google.ts"),
      route("tasks", "routes/admin/tasks.tsx"),
      route("tasks/new", "routes/admin/tasks-new.tsx"),
      route("tasks/:taskId", "routes/admin/tasks-task.tsx"),
      route("discussions", "routes/admin/discussions.tsx"),
      route("discussions/version", "routes/admin/discussions-version.ts"),
      route("discussions/reactions", "routes/admin/discussions-reactions.ts"),
      route("discussions/pictures/:key?", "routes/admin/discussions-pictures.ts"),
      route("settings", "routes/admin/settings.tsx"),
      // Limicon Events: the list, an event as the team views it, and the tabs that edit one. Without a
      // year in the address, the editing tabs are the current event's.
      route("limicon", "routes/admin/limicon.tsx"),
      route("limicon/new", "routes/admin/limicon-new.tsx"),
      route("limicon/:year", "routes/admin/limicon-view.tsx", [
        index("routes/admin/limicon-view-index.ts"),
        route("overview", "routes/admin/limicon-overview.tsx"),
        route("guests", "routes/admin/limicon-guests.tsx"),
        route("sessions", "routes/admin/limicon-sessions.tsx"),
        route("revenue", "routes/admin/limicon-revenue.tsx"),
      ]),
      route("limicon/:year?", "routes/admin/limicon-layout.tsx", [
        route("event", "routes/admin/limicon-event.tsx"),
        route("tickets", "routes/admin/limicon-tickets.tsx"),
        route("discounts", "routes/admin/limicon-discounts.tsx"),
        route("settings", "routes/admin/limicon-settings.tsx"),
        route("links", "routes/admin/limicon-links.tsx"),
      ]),
      route("users", "routes/admin/users.tsx"),
      route("users/:userId", "routes/admin/user.tsx"),
      route("sessions/:sessionId", "routes/admin/session-edit.tsx"),
      route("sessions", "routes/admin/sessions.tsx"),
      route("orders", "routes/admin/orders.tsx"),
      route("guests", "routes/admin/guests.tsx"),
      route("limicon/:year?/form", "routes/admin/registration-form.tsx"),
      route("faq", "routes/admin/faq.tsx"),
      route("policies", "routes/admin/policies.tsx"),
      route("website", "routes/admin/website.tsx"),
      route("website/:slug", "routes/admin/website-page.tsx"),
      route("policies/:slug", "routes/admin/policy-edit.tsx"),
      route("forms", "routes/admin/forms.tsx"),
      route("forms/submissions", "routes/admin/form-submissions.ts"),
      route("forms/submissions/:kind", "routes/admin/form-submissions-kind.tsx"),
      // Stitchfest: when and what it is, and approving members' applications.
      route("forms/stitchfest/event", "routes/admin/stitchfest-event.tsx"),
      route("forms/stitchfest/applications", "routes/admin/stitchfest-applications.tsx"),
      route("forms/:form", "routes/admin/form-edit.tsx"),
      route("forms/custom/:slug", "routes/admin/custom-form-edit.tsx"),
      route("forms/custom/:slug/preview", "routes/admin/custom-form-preview.tsx"),
      route("forms/custom/:slug/responses", "routes/admin/custom-form-responses.tsx"),
      route("forms/:form/preview", "routes/admin/form-preview.tsx"),
      route("roles", "routes/admin/roles.tsx"),
      route("roles/:key", "routes/admin/role.tsx"),
      route("team", "routes/admin/team.tsx"),
      route("reports", "routes/admin/reports.tsx"),
      route("incidents", "routes/admin/incidents.tsx"),
      route("co-creation", "routes/admin/co-creation.tsx"),
      route("archive", "routes/admin/archive.tsx"),
      route("mailing-list", "routes/admin/mailing-list.tsx"),
      // Emails: the Inbox, Campaigns and Automations tabs (components/email-tabs.tsx).
      route("emails", "routes/admin/emails.ts"),
      route("campaigns", "routes/admin/campaigns.tsx"),
      route("campaigns/templates", "routes/admin/campaign-templates.ts"),
      route("campaigns/:campaignId", "routes/admin/campaign.tsx"),
      route("automations", "routes/admin/automations.tsx"),
      route("automations/:key", "routes/admin/automation-edit.tsx"),
      route("automations/:key/tracking", "routes/admin/automation-tracking.tsx"),
      route("inbox", "routes/admin/inbox-layout.tsx", [
        index("routes/admin/inbox.tsx"),
        route("compose", "routes/admin/inbox-compose.tsx"),
        route("settings", "routes/admin/inbox-settings.tsx"),
        route("settings/groups", "routes/admin/inbox-groups.tsx"),
        route("settings/groups/:groupId", "routes/admin/inbox-group.tsx"),
        route("recipients", "routes/admin/inbox-recipients.ts"),
        route(":threadId", "routes/admin/inbox-thread.tsx"),
      ]),
    ]),
    // Registration, step by step, with nothing to fill in. It fills the screen, so it's outside the console's layout.
    route("limicon/:year?/registration", "routes/admin/registration-preview.tsx"),
    route("insights.csv", "routes/admin/insights-csv.ts"),
    // The menu's Insights badge, counted after the page shows.
    route("insights-badge", "routes/admin/insights-badge.ts"),
    route("users.csv", "routes/admin/users-csv.ts"),
    route("users/resubscribe", "routes/admin/users-resubscribe.ts"),
    route("mailing-list.csv", "routes/admin/mailing-list-csv.ts"),
    route("upload", "routes/admin/upload.ts"),
  ]),

  // Where the LIMICON app on a phone starts, and turning its notifications on (docs/feature-phone-app.md).
  route("app", "routes/app.ts"),
  route("phone-alerts", "routes/phone-alerts.ts"),
  // The live build, for open tabs checking whether a deploy replaced theirs.
  route("version", "routes/version.ts"),
  // What pages report was opened and used, for Limicon's statistics.
  route("api/events", "routes/api/events.ts"),
  // The preview card in the Share Limicon pop-up.
  route("api/share", "routes/api/share.ts"),
  route("media/:key", "routes/media.ts"),
  route("upload/photo", "routes/upload-photo.ts"),
  route("auth/callback", "routes/auth-callback.tsx"),
  // One-click sign-in from Limicon to Liminal Calendar (app/lib/liminal-handoff.ts).
  route("auth/handoff", "routes/auth-handoff.ts"),
  route("sign-out", "routes/sign-out.tsx"),
  // Stripe calls this when a ticket is paid for; it checks Stripe's signature itself.
  route("stripe/webhook", "routes/stripe-webhook.ts"),
  // Postmark posts email sent to the team inbox's reply address here, with its password.
  route("postmark/inbound", "routes/postmark-inbound.ts"),
  // Postmark posts deliveries, opens, clicks, bounces and unsubscribes here, with its password.
  route("postmark/events", "routes/postmark-events.ts"),
] satisfies RouteConfig;
