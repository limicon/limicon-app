import { createRequestHandler } from "react-router";

import { runAdminEventSync } from "../app/lib/admin-event-sync.server";
import { rollUpAnalytics } from "../app/lib/analytics-totals.server";
import { queueTimedAlerts } from "../app/lib/admin-alerts.server";
import { serveBuildFile } from "../app/lib/build-files";
import { createDb } from "../app/lib/db.server";
import { googleCalendarConfig, runCalendarSync } from "../app/lib/google-calendar.server";
import { purgeFinishedEmails, queueEventReminders, queueHostEmails, sendDueEmails } from "../app/lib/email-outbox.server";
import { purgeGuestRegistrations } from "../app/lib/guest-registration.server";
import { purgeDeletedThreads } from "../app/lib/inbox.server";
import { liminalHostRedirect } from "../app/lib/liminal";
import { sendDuePhoneAlerts } from "../app/lib/phone-alerts-send.server";
import { httpsRedirect } from "../app/lib/security-headers";
import { hideRemovedMedia } from "../app/lib/removed-media.server";
import { extendOpenSeries } from "../app/lib/sessions.server";
import { purgeAttempts } from "../app/lib/attempt-limits.server";
import { describeError } from "../app/lib/log-error";

const requestHandler = createRequestHandler(
  () => import("virtual:react-router/server-build"),
  import.meta.env.MODE,
);

export default {
  async fetch(request, env) {
    const secure = httpsRedirect(request.url, env.APP_URL);
    if (secure) return Response.redirect(secure, 308);
    // While a deploy spreads, a page can ask for a file only another version has.
    const buildFile = await serveBuildFile(request, env.MEDIA).catch((error) => {
      console.error({ message: "Serving a build file's copy failed", error: describeError(error) });
      return null;
    });
    if (buildFile) return buildFile;
    // Liminal Calendar's own domain points here too (docs/feature-liminal-calendar.md).
    const liminalUrl = (env as unknown as Record<string, string | undefined>).LIMINAL_URL;
    const elsewhere = liminalHostRedirect(new URL(request.url), env.APP_URL, liminalUrl);
    if (elsewhere) return Response.redirect(new URL(elsewhere, request.url).toString(), 302);
    return requestHandler(request);
  },

  // Every minute (cloudflare.config.ts `triggers`): adds the next dates of series with no end date,
  // which does nothing while each has 12 weeks ahead, erases the team inbox's threads deleted more
  // than 30 days ago, then syncs Google Calendar with any session still queued, which retries syncs
  // that failed after a form post, sends the Organizing Team's events the same way and reads what's changed on their Google calendar, queues hosts' reminders and thank-yous, the reminder a week before Limicon, and role holders' scheduled updates, and sends the automated
  // emails that are due, once Postmark's token is set. Phone alerts go first, so nothing slow holds
  // them up: those that couldn't be sent when they were posted. A step that fails is logged, and the
  // rest go ahead.
  // Once an hour it also takes removed photos and files offline.
  //
  // Once a day, a second trigger only counts Limicon's statistics and deletes events, unpaid
  // registrations and counted attempts past their date.
  async scheduled(controller, env) {
    const config = googleCalendarConfig(env as unknown as Record<string, unknown>);
    const sql = createDb(env.HYPERDRIVE.connectionString);
    const step = (name: string, work: Promise<unknown>) =>
      work.catch((error) => console.error({ message: `Scheduled run: ${name} failed`, error: describeError(error) }));
    try {
      if (controller.cron && controller.cron !== "* * * * *") {
        await step("counting statistics", rollUpAnalytics(sql));
        await step("erasing unpaid registrations", purgeGuestRegistrations(sql));
        await step("erasing limited attempts", purgeAttempts(sql));
        return;
      }
      const pushKey = (env as unknown as Record<string, string | undefined>).PUSH_KEY?.trim();
      if (pushKey) await step("phone alerts", sendDuePhoneAlerts(sql, pushKey));
      await step("extending series", extendOpenSeries(sql));
      await step("erasing deleted inbox threads", purgeDeletedThreads(sql));
      await step("calendar sync", runCalendarSync(sql, config));
      await step("admin calendar sync", runAdminEventSync(sql, config, { read: true }));
      const token = (env as unknown as Record<string, string | undefined>).POSTMARK_SERVER_TOKEN?.trim();
      await step("clearing finished emails", purgeFinishedEmails(sql));
      await step("queueing hosts' emails", queueHostEmails(sql));
      await step("queueing Limicon's reminder", queueEventReminders(sql));
      await step("queueing scheduled updates", queueTimedAlerts(sql));
      if (token) await step("sending emails", sendDueEmails(sql, { token, origin: env.APP_URL }));
      if (new Date(controller.scheduledTime).getUTCMinutes() === 40) await step("taking removed files offline", hideRemovedMedia(sql, env.MEDIA));
    } finally {
      await sql.end();
    }
  },
} satisfies ExportedHandler<Env>;
