import { useState } from "react";
import { data, Form, Link, useNavigation } from "react-router";

import { card, FieldError, inputClass, Notice, PageHeading, primaryButton, secondaryButton } from "~/components/admin-ui";
import { NotificationChoices } from "~/components/notification-choices";
import { AddToPhone, ThisDevice } from "~/components/phone-notifications";
import { servicesContext } from "~/context";
import { alertsFor, nextTime, parseTime, readAlertSettings, timeValue, UPDATE_TIMES_MAX, type AdminAlert } from "~/lib/admin-alerts";
import { badgesFor } from "~/lib/admin-badges";
import { getShownBadges, saveShownBadges } from "~/lib/admin-badges.server";
import { getAlertSettings, saveAlertSettings } from "~/lib/admin-alerts.server";
import { zoneName } from "~/lib/format-time";
import { INBOX_LIMITS } from "~/lib/inbox";
import { getSignature, saveSignature } from "~/lib/inbox.server";
import { getViewerZone } from "~/lib/viewer-zone.server";
import { pushPublicKey } from "~/lib/web-push.server";
import type { Route } from "./+types/settings";

export function meta({}: Route.MetaArgs) {
  return [{ title: "Settings · Admin · Limicon" }];
}

/** Everyone with a role has their own; the console's layout lets only them in. */
export async function loader({ context, request }: Route.LoaderArgs) {
  const services = context.get(servicesContext);
  const db = services.db();
  const viewer = services.viewer!.userId;
  const privileges = await services.privileges();
  const canInbox = privileges.has("admin") || privileges.has("inbox");
  const [settings, { zone }, signature, shown] = await Promise.all([
    getAlertSettings(db, viewer),
    getViewerZone(db, viewer, request.headers.get("Cookie")),
    canInbox ? getSignature(db, viewer) : null,
    getShownBadges(db, { id: viewer, privileges }),
  ]);
  const pushKey = pushPublicKey(services.settings.pushKey);
  const badges = badgesFor(privileges).map(({ key, label, help, pages, always }) => ({ key, label, help, always: Boolean(always), countsNew: Boolean(pages), shown: shown.has(key) }));
  return { badges, pushKey, settings, alerts: alertsFor(privileges), zone: zoneName(zone), email: services.viewer!.email, canInbox, signature: signature ?? "" };
}

type ActionData = { saved?: "emails" | "badges" | "signature"; emailsError?: string; signatureError?: string; signature?: string };

export async function action({ context, request }: Route.ActionArgs) {
  const services = context.get(servicesContext);
  const db = services.db();
  const viewer = services.viewer!.userId;
  const privileges = await services.privileges();
  const form = await request.formData();
  if (form.get("intent") === "emails") {
    const read = readAlertSettings(form, privileges);
    if (!read.ok) return data<ActionData>({ emailsError: read.error }, { status: 400 });
    const { zone } = await getViewerZone(db, viewer, request.headers.get("Cookie"));
    await saveAlertSettings(db, viewer, read.settings, zone);
    return data<ActionData>({ saved: "emails" });
  }
  if (form.get("intent") === "badges") {
    await saveShownBadges(db, { id: viewer, privileges }, new Set(form.getAll("badge").map(String)));
    return data<ActionData>({ saved: "badges" });
  }
  if (form.get("intent") === "signature" && (privileges.has("admin") || privileges.has("inbox"))) {
    const body = String(form.get("signature") ?? "").replace(/\r\n/g, "\n").trim();
    if (body.length > INBOX_LIMITS.signature) {
      return data<ActionData>({ signatureError: `Keep your signature under ${INBOX_LIMITS.signature} characters.`, signature: body }, { status: 400 });
    }
    await saveSignature(db, viewer, body);
    return data<ActionData>({ saved: "signature" });
  }
  throw data("Unknown action", { status: 400 });
}

/** The viewer's own settings: what the console tells them about by email and phone, their badges, and their signature. */
export default function SettingsPage({ loaderData, actionData }: Route.ComponentProps) {
  const { badges, pushKey, settings, alerts, zone, email, canInbox, signature } = loaderData;
  const busy = useNavigation().state !== "idle";
  const [scheduled, setScheduled] = useState(settings.scheduled);
  const [times, setTimes] = useState(() => (settings.times.length ? settings.times : [nextTime([])]).map((t, id) => ({ id, value: timeValue(t) })));
  const groups = [...new Set(alerts.map((a) => a.group))];

  const addTime = () =>
    setTimes((current) => [
      ...current,
      { id: Math.max(-1, ...current.map((t) => t.id)) + 1, value: timeValue(nextTime(current.map((t) => parseTime(t.value)).filter((t): t is number => t !== null))) },
    ]);

  return (
    <>
      <PageHeading title="Settings">
        <p>Your own settings. Only you can see or change them. Settings for the event itself are under Limicon.</p>
      </PageHeading>
      {actionData?.saved === "emails" && <Notice>Saved your notifications.</Notice>}
      {actionData?.saved === "badges" && <Notice>Saved your badges.</Notice>}
      {actionData?.saved === "signature" && <Notice>Signature saved.</Notice>}

      <section id="notifications" className={`${card} mb-6 scroll-mt-20`} aria-labelledby="notifications-heading">
        <h2 id="notifications-heading" className="text-lg font-semibold">Notifications</h2>
        <p className="mt-1 mb-4 text-sm">
          Emails go to {email}. {pushKey && "Phone notifications come right away and show the start of the message, on your lock screen too. "}For mentions, comments and replies in Community Discussions, use your <Link to="/members/settings" className="underline">Members area settings</Link>.
        </p>
        {pushKey && <ThisDevice pushKey={pushKey} />}
        <Form method="post" className="mt-4">
          {pushKey && <input type="hidden" name="phoneShown" value="1" />}
          <fieldset>
            <legend className="font-medium">How would you like your emails?</legend>
            <label className="mt-2 flex items-start gap-3">
              <input type="radio" name="delivery" value="each" checked={!scheduled} onChange={() => setScheduled(false)} className="mt-1 size-4" />
              <span>An email each time something happens</span>
            </label>
            <label className="mt-2 flex items-start gap-3">
              <input type="radio" name="delivery" value="scheduled" checked={scheduled} onChange={() => setScheduled(true)} className="mt-1 size-4" />
              <span>
                Scheduled updates
                <span className="block text-sm opacity-80">Everything that needs your attention in one email, at the times you choose, instead of an email for each thing.</span>
              </span>
            </label>
          </fieldset>

          <div hidden={!scheduled} className="mt-5">
            <h3 className="font-medium">When to email me</h3>
            <p className="mt-1 text-sm opacity-80">
              Every day, in {zone}. Each update lists {updateContents(alerts)} Overdue tasks come first, then what&rsquo;s due today or tomorrow, what&rsquo;s new since the last update, and what&rsquo;s ongoing. If nothing needs you, no email is sent.
            </p>
            <ul className="mt-3 grid gap-2">
              {times.map((time, i) => (
                <li key={time.id} className="flex items-center gap-2">
                  <input type="time" name="time" aria-label={`Time ${i + 1}`} value={time.value}
                    onChange={(event) => setTimes((current) => current.map((t) => (t.id === time.id ? { ...t, value: event.target.value } : t)))}
                    aria-invalid={!!actionData?.emailsError} aria-describedby={actionData?.emailsError ? "times-error" : undefined} className={`${inputClass} w-auto!`} />
                  {times.length > 1 && (
                    <button type="button" onClick={() => setTimes((current) => current.filter((t) => t.id !== time.id))} aria-label={`Remove time ${i + 1}`}
                      className="grid size-8 place-items-center rounded-lg hover:bg-black/5 dark:hover:bg-white/10">
                      <span aria-hidden="true">✕</span>
                    </button>
                  )}
                </li>
              ))}
            </ul>
            <FieldError id="times-error" message={actionData?.emailsError} />
            {times.length < UPDATE_TIMES_MAX ? (
              <button type="button" onClick={addTime} className={`${secondaryButton} mt-3`}>+ Add another time</button>
            ) : (
              <p className="mt-3 text-sm opacity-80">That&apos;s the most you can have: {UPDATE_TIMES_MAX} a day.</p>
            )}
          </div>

          {/* While updates are scheduled the email choices are hidden, not left out, so they're kept for switching back. */}
          <div hidden={scheduled && !pushKey} className="mt-5 grid gap-5">
            <h3 className="font-medium">{scheduled ? "Notify my phone when" : "Notify me when"}</h3>
            {groups.map((group) => (
              <NotificationChoices
                key={group}
                caption={group}
                choices={alerts.filter((a) => a.group === group)}
                email={{ name: "alert", chosen: settings.alerts }}
                phone={pushKey ? { name: "phoneAlert", chosen: settings.phone } : null}
                emailHidden={scheduled}
              />
            ))}
          </div>

          <button type="submit" name="intent" value="emails" disabled={busy} className={`${primaryButton} mt-5`}>Save</button>
        </Form>
      </section>

      <section id="badges" className={`${card} mb-6 scroll-mt-20`} aria-labelledby="badges-heading">
        <h2 id="badges-heading" className="text-lg font-semibold">Badges</h2>
        <p className="mt-1 text-sm">
          The red numbers beside items in the console&rsquo;s menu. Tick the ones you&rsquo;d like to see.
        </p>
        <Form method="post" className="mt-4">
          <BadgeChoices legend="Waiting for someone" help="These go down as things are dealt with." badges={badges.filter((b) => !b.countsNew)} />
          <BadgeChoices legend="New since you last looked" help="These count from when you turn them on, and clear when you open the page." badges={badges.filter((b) => b.countsNew)} />
          <button type="submit" name="intent" value="badges" disabled={busy} className={`${primaryButton} mt-5`}>Save badges</button>
        </Form>
      </section>

      <section id="phone-app" className={`${card} mb-6 scroll-mt-20`} aria-labelledby="phone-app-heading">
        <h2 id="phone-app-heading" className="text-lg font-semibold">LIMICON on your phone</h2>
        <AddToPhone />
      </section>

      {canInbox && (
        <section id="signature" className={card} aria-labelledby="signature-heading">
          <h2 id="signature-heading" className="text-lg font-semibold">My signature</h2>
          <p className="mt-1 mb-3 text-sm">Added under each new email and reply you write in the team inbox. You can change it in each email before sending.</p>
          <Form method="post">
            <label htmlFor="signature-box" className="sr-only">My signature</label>
            <textarea id="signature-box" name="signature" rows={5} maxLength={INBOX_LIMITS.signature} defaultValue={actionData?.signature ?? signature}
              placeholder={"Lauren\nLimicon Organizing Team"} aria-invalid={!!actionData?.signatureError}
              aria-describedby={actionData?.signatureError ? "signature-error" : undefined} className={inputClass} />
            <FieldError id="signature-error" message={actionData?.signatureError} />
            <div>
              <button type="submit" name="intent" value="signature" disabled={busy} className={`${primaryButton} mt-3`}>Save signature</button>
            </div>
          </Form>
        </section>
      )}
    </>
  );
}

function BadgeChoices({ legend, help, badges }: { legend: string; help: string; badges: { key: string; label: string; help: string; always: boolean; shown: boolean }[] }) {
  if (badges.length === 0) return null;
  return (
    <fieldset className="mt-5 first:mt-0">
      <legend className="font-medium">{legend}</legend>
      <p className="text-sm opacity-80">{help}</p>
      <ul className="mt-2 grid gap-2">
        {badges.map((badge) => (
          <li key={badge.key}>
            <label className={`flex items-start gap-3 ${badge.always ? "cursor-not-allowed text-[#5c5c5c] dark:text-[#b8b8b8]" : ""}`}>
              <input type="checkbox" name="badge" value={badge.key} defaultChecked={badge.shown} disabled={badge.always} aria-describedby={`badge-${badge.key}`} className="mt-1 size-4" />
              <span>
                {badge.label}
                <span id={`badge-${badge.key}`} className={`block text-sm ${badge.always ? "" : "opacity-80"}`}>{badge.help}{badge.always && " Always on, so nobody misses something urgent."}</span>
              </span>
            </label>
          </li>
        ))}
      </ul>
    </fieldset>
  );
}

/** What a scheduled update lists for someone with these alerts, as a sentence's end. */
function updateContents(alerts: AdminAlert[]): string {
  const has = (key: string) => alerts.some((a) => a.key === key);
  const parts = [
    "your open tasks",
    "new comments that tag you",
    ...(has("discussion_any") ? ["what's new in Discussions"] : []),
    ...(has("inbox_new") ? ["emails that need attention"] : []),
    ...(has("incident_new") ? ["incident and Community Discussions reports to address"] : []),
  ];
  return `${parts.join(", ")}, and how many Members area notifications you haven't read.`;
}
