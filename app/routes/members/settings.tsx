import { data, Form, Link, redirect, useNavigation } from "react-router";

import { card, primaryButton } from "~/components/admin-ui";
import { AiIntegrationField } from "~/components/ai-integration-field";
import { DeactivateAccount } from "~/components/deactivate-account";
import { NotificationChoices } from "~/components/notification-choices";
import { AddToPhone, ThisDevice } from "~/components/phone-notifications";
import { servicesContext } from "~/context";
import { DEFAULT_AI_LEVEL, isAiLevel, type AiLevel } from "~/lib/ai-integration";
import { deactivateAccount, isOnlyAdmin } from "~/lib/deactivation.server";
import { EMAIL_CHOICES, readEmailChoices } from "~/lib/email-choices";
import { canResubscribe, describeStopped } from "~/lib/email-suppressions";
import { resubscribe, stoppedEmails } from "~/lib/email-suppressions.server";
import { zoneName } from "~/lib/format-time";
import { getOwnSettings, saveOwnSettings } from "~/lib/profiles.server";
import { getOwnTimeZone, setOwnTimeZone } from "~/lib/viewer-zone.server";
import { pushPublicKey } from "~/lib/web-push.server";
import { isValidTimeZone, timeZoneNames } from "~/lib/zoned-time";
import type { Route } from "./+types/settings";

export function meta({}: Route.MetaArgs) {
  return [{ title: "Settings · Members · Limicon" }];
}

export async function loader({ context }: Route.LoaderArgs) {
  const services = context.get(servicesContext);
  const db = services.db();
  const userId = services.viewer!.userId;
  const email = services.viewer!.email;
  const [settings, timeZone, onlyAdmin, stopped] = await Promise.all([
    getOwnSettings(db, userId),
    getOwnTimeZone(db, userId),
    isOnlyAdmin(db, userId),
    email ? stoppedEmails(db, email) : [],
  ]);
  if (!settings) throw data("Profile not found", { status: 404 });
  // A saved zone the list leaves out, such as an older name, stays a choice, so saving keeps it.
  const timeZones = timeZoneNames();
  if (timeZone && !timeZones.includes(timeZone)) timeZones.unshift(timeZone);
  return { settings, email, timeZone, timeZones, onlyAdmin, stopped, pushKey: pushPublicKey(services.settings.pushKey) };
}

/** Saves the signed-in member's own settings, or deactivates their account, and only theirs. */
export async function action({ request, context }: Route.ActionArgs) {
  const services = context.get(servicesContext);
  const db = services.db();
  const userId = services.viewer!.userId;
  const form = await request.formData();
  if (form.get("intent") === "deactivate") {
    const result = await deactivateAccount(db, { profileId: userId, by: userId });
    if (!result.ok) return data({ saved: false, problem: result.problem }, { status: 409 });
    // Ends every device's session. If that fails, the account is still closed: each request checks it.
    const { error } = await services.supabase.auth.signOut({ scope: "global" });
    if (error) console.error("Signing out a deactivated account failed", error);
    throw redirect("/sign-in?deactivated");
  }
  if (form.get("intent") === "resubscribe") {
    const token = services.settings.postmarkServerToken;
    const email = services.viewer!.email;
    if (!token || !email) return data({ saved: false, problem: undefined, resubscribeProblem: "Resubscribing isn't working right now. Please email team@limicon.org." }, { status: 503 });
    try {
      const { left } = await resubscribe(db, token, email);
      return { saved: false, problem: undefined, resubscribed: true, left: left.length };
    } catch {
      return data({ saved: false, problem: undefined, resubscribeProblem: "Resubscribing didn't work. Please try again in a minute." }, { status: 502 });
    }
  }
  const saved = await getOwnSettings(db, userId);
  const byEmail = readEmailChoices(form.getAll("emailNotify"));
  await saveOwnSettings(db, userId, {
    showEmail: form.get("showEmail") === "on",
    showRsvps: form.get("showRsvps") === "on",
    showActivity: form.get("showActivity") === "on",
    allowMessages: form.get("allowMessages") === "on",
    showInDirectory: form.get("showInDirectory") === "on",
    // A page opened before this choice existed doesn't post it, which isn't opting out.
    countVisits: form.has("countVisitsShown") ? form.get("countVisits") === "on" : (saved?.countVisits ?? true),
    // A form without a level, such as one from an old tab, never gives AI more than they chose.
    aiIntegration: isAiLevel(form.get("aiIntegration")) ? (form.get("aiIntegration") as AiLevel) : (saved?.aiIntegration ?? DEFAULT_AI_LEVEL),
    // With nothing ticked no email goes out, and the last choices stay saved, for resubscribing to bring back.
    emailNotifications: byEmail.length > 0,
    emailNotify: byEmail.length > 0 ? byEmail : (saved?.emailNotify ?? []),
    // The phone's choices show only once phone notifications are set up.
    phoneNotify: form.has("phoneNotifyShown") ? readEmailChoices(form.getAll("phoneNotify")) : (saved?.phoneNotify ?? []),
  });
  // Empty is Automatic. A missing or unknown zone leaves the saved one alone.
  const timeZone = form.get("timeZone");
  if (timeZone === "") await setOwnTimeZone(db, userId, null);
  else if (typeof timeZone === "string" && isValidTimeZone(timeZone)) await setOwnTimeZone(db, userId, timeZone);
  return { saved: true, problem: undefined };
}

const label = "font-medium";
// Some of these show the email address, which can be longer than a phone is wide.
const help = "block text-sm opacity-80 wrap-anywhere";

export default function Settings({ loaderData, actionData }: Route.ComponentProps) {
  const { settings, email, timeZone, timeZones, onlyAdmin, stopped, pushKey } = loaderData;
  const resubscribed = actionData && "resubscribed" in actionData;
  const navigation = useNavigation();
  const busy = navigation.state !== "idle";

  return (
    <div>
      <h1 className="text-3xl font-semibold">Settings</h1>

      <section aria-labelledby="account-heading" className={`${card} mt-6`}>
        <h2 id="account-heading" className="text-xl font-semibold">Your account</h2>
        <p className="mt-2">You sign in as <span className="font-medium wrap-anywhere">{email}</span>.</p>
        <p className="mt-2 text-sm opacity-80">
          Your name, picture and the rest of your profile are on <Link to="/members/profile" className="underline">Edit profile</Link>.
        </p>
      </section>

      {(stopped.length > 0 || resubscribed || (actionData && "resubscribeProblem" in actionData)) && (
        <section aria-labelledby="stopped-heading" className={`${card} mt-6`}>
          <h2 id="stopped-heading" className="text-xl font-semibold">You aren't getting some of our emails</h2>
          {stopped.length > 0 && (
            <>
              <p className="mt-2 wrap-anywhere">Our email service stopped sending to {email}:</p>
              <ul className="mt-1 list-disc pl-5">
                {describeStopped(stopped).map((line) => <li key={line}>{line}</li>)}
              </ul>
            </>
          )}
          {resubscribed ? (
            <p role="status" className="mt-3 font-medium">
              {actionData.left === 0 ? "✓ You're resubscribed." : "✓ Done where we could. An address that marked one of our emails as spam can't get them again; email team@limicon.org to use another address."}
            </p>
          ) : stopped.some(canResubscribe) ? (
            <Form method="post" className="mt-4">
              <button type="submit" name="intent" value="resubscribe" disabled={busy} className={primaryButton}>Resubscribe me</button>
            </Form>
          ) : (
            <p className="mt-3 text-sm">You marked one of our emails as spam, so we can't send to this address again. Email team@limicon.org to use another address.</p>
          )}
          {actionData && "resubscribeProblem" in actionData && <p role="alert" className="mt-3 text-sm font-medium">{actionData.resubscribeProblem}</p>}
        </section>
      )}

      <Form method="post" className="mt-6 grid gap-6">
      <section className={card} aria-labelledby="time-zone-heading">
        <h2 id="time-zone-heading" className="text-xl font-semibold">Time zone</h2>
        <label htmlFor="timeZone" className={`mt-4 block ${label}`}>Show times in</label>
        <select
          id="timeZone"
          name="timeZone"
          defaultValue={timeZone ?? ""}
          aria-describedby="time-zone-help"
          className="mt-1 w-full max-w-md rounded-lg border border-brand-9db5b9 bg-white px-3 py-2 dark:border-brand-3a5359 dark:bg-brand-0f1c1e"
        >
          <option value="">Automatic (my device's time zone)</option>
          {timeZones.map((name) => <option key={name} value={name}>{zoneName(name)}</option>)}
        </select>
        <p id="time-zone-help" className={`mt-2 ${help}`}>The schedule and other times in the Members area use this time zone, on every device.</p>
      </section>

      <section className={`${card} grid gap-4`} aria-labelledby="privacy-heading">
        <h2 id="privacy-heading" className="text-xl font-semibold">Privacy</h2>
        <label className="flex items-start gap-3">
          <input type="checkbox" name="showEmail" defaultChecked={settings.showEmail} className="mt-1 size-4" />
          <span>
            <span className={label}>Show my email address on my profile</span>
            <span className={help}>Members will see {email ?? "your email"} and an Email button.</span>
          </span>
        </label>
        <label className="flex items-start gap-3">
          <input type="checkbox" name="showRsvps" defaultChecked={settings.showRsvps} className="mt-1 size-4" />
          <span>
            <span className={label}>Show my RSVPs on my profile</span>
            <span className={help}>Members will see the sessions you've RSVP'd to.</span>
          </span>
        </label>
        <label className="flex items-start gap-3">
          <input type="checkbox" name="showActivity" defaultChecked={settings.showActivity} className="mt-1 size-4" />
          <span>
            <span className={label}>Show my recent activity on my profile</span>
            <span className={help}>Members will see your latest posts and comments. When this is off, they can still see them where you posted them.</span>
          </span>
        </label>
        <label className="flex items-start gap-3">
          <input type="checkbox" name="allowMessages" defaultChecked={settings.allowMessages} className="mt-1 size-4" />
          <span>
            <span className={label}>Let members send me private messages</span>
            <span className={help}>Messages stay within the Limicon site. When this is off, your profile has no Message button, nobody can add you to a group chat, and you can read your chats but not write in them. Groups you're already in keep getting messages until you leave them.</span>
          </span>
        </label>
        <label className="flex items-start gap-3">
          <input type="checkbox" name="showInDirectory" defaultChecked={settings.showInDirectory} className="mt-1 size-4" />
          <span>
            <span className={label}>List me under All members</span>
            <span className={help}>When this is off, members can still open your profile from your name, such as beside a post.</span>
          </span>
        </label>
        <input type="hidden" name="countVisitsShown" value="1" />
        <label className="flex items-start gap-3">
          <input type="checkbox" name="countVisits" defaultChecked={settings.countVisits} className="mt-1 size-4" />
          <span>
            <span className={label}>Count my visits in Limicon's statistics</span>
            <span className={help}>Which pages and features get used, to help us improve Limicon. What you write or search for is never part of it. When this is off, nothing recorded says it was you.</span>
          </span>
        </label>
      </section>

      {/* My matches links straight here for members who opted out of it. */}
      <section id="ai" className={`${card} grid scroll-mt-20 gap-4`} aria-labelledby="ai-heading">
        <h2 id="ai-heading" className="text-xl font-semibold">AI</h2>
        <p className={help}>
          AI never reads your email or links. Below full integration, nothing made from your profile is kept, and members
          find you only by the exact words on it.
        </p>
        <AiIntegrationField initial={settings.aiIntegration} />
      </section>

      <section id="notifications" className={`${card} grid scroll-mt-20 gap-4`} aria-labelledby="notifications-heading">
        <div>
          <h2 id="notifications-heading" className="text-xl font-semibold">Notifications</h2>
          <p className={`mt-2 ${help}`}>
            Emails go to {email ?? "your email address"}, and those about comments and mentions wait ten minutes, in case you read them here first. The bell on every Members page shows everything either way.
            {pushKey && " Phone notifications come right away and show the start of the message, on your lock screen too."}
          </p>
        </div>
        {pushKey && <ThisDevice pushKey={pushKey} />}
        {pushKey && <input type="hidden" name="phoneNotifyShown" value="1" />}
        <NotificationChoices
          caption="Notify me when"
          choices={EMAIL_CHOICES}
          email={{ name: "emailNotify", chosen: settings.emailNotifications ? settings.emailNotify : [] }}
          phone={pushKey ? { name: "phoneNotify", chosen: settings.phoneNotify } : null}
        />
      </section>

        <div className="flex flex-wrap items-center gap-3">
          <button type="submit" disabled={busy} className={primaryButton}>{busy ? "Saving…" : "Save settings"}</button>
          {actionData?.saved && !busy && <p role="status">Saved.</p>}
        </div>
      </Form>

      <section id="phone-app" aria-labelledby="phone-app-heading" className={`${card} mt-6 scroll-mt-20`}>
        <h2 id="phone-app-heading" className="text-xl font-semibold">LIMICON on your phone</h2>
        <AddToPhone />
      </section>

      <Form method="post" action="/sign-out" className="mt-6">
        <button type="submit" className="underline">Sign out</button>
      </Form>

      <DeactivateAccount onlyAdmin={onlyAdmin} problem={actionData?.problem} />
    </div>
  );
}
