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
      route("chats", "routes/members/chats.tsx"),
      route("chats/people", "routes/members/chat-people.ts"),
      route("chats/reactions", "routes/members/chat-reactions.ts"),
      route("chats/pictures/:key?", "routes/members/chat-pictures.ts"),
      route("chats/groups/:chatId", "routes/members/chat-group.tsx"),
      route("chats/:profileId", "routes/members/chat.tsx"),
      route("people", "routes/members/people.tsx"),
      route("people/matches", "routes/members/people-matches.ts"),
      route("people/:profileId", "routes/members/profile.tsx"),
      route("profile", "routes/members/profile-edit.tsx"),
      route("music/:key?", "routes/members/profile-music.ts"),
      route("settings", "routes/members/settings.tsx"),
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
      route("host", "routes/members/host.tsx"),
      route("host/guidelines", "routes/members/host-guidelines.tsx"),
      route("host/new", "routes/members/host-new.tsx"),
      route("host/people", "routes/members/host-people.ts"),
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
      route("tasks", "routes/admin/tasks.tsx"),
      route("tasks/new", "routes/admin/tasks-new.tsx"),
      route("tasks/:taskId", "routes/admin/tasks-task.tsx"),
      route("settings", "routes/admin/settings.tsx"),
      route("limicon", "routes/admin/limicon.tsx"),
      route("users", "routes/admin/users.tsx"),
      route("users/:userId", "routes/admin/user.tsx"),
      route("sessions/:sessionId", "routes/admin/session-edit.tsx"),
      route("sessions", "routes/admin/sessions.tsx"),
      route("orders", "routes/admin/orders.tsx"),
      route("guests", "routes/admin/guests.tsx"),
      route("limicon/form", "routes/admin/registration-form.tsx"),
      route("faq", "routes/admin/faq.tsx"),
      route("policies", "routes/admin/policies.tsx"),
      route("website", "routes/admin/website.tsx"),
      route("website/:slug", "routes/admin/website-page.tsx"),
      route("policies/:slug", "routes/admin/policy-edit.tsx"),
      route("forms", "routes/admin/forms.tsx"),
      route("forms/submissions", "routes/admin/form-submissions.tsx"),
      route("forms/submissions/:kind", "routes/admin/form-submissions-kind.tsx"),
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
    route("users.csv", "routes/admin/users-csv.ts"),
    route("users/resubscribe", "routes/admin/users-resubscribe.ts"),
    route("mailing-list.csv", "routes/admin/mailing-list-csv.ts"),
    route("upload", "routes/admin/upload.ts"),
  ]),

  // The live build, for open tabs checking whether a deploy replaced theirs.
  route("version", "routes/version.ts"),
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
