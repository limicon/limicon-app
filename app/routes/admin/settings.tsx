import { useState } from "react";
import { data, Form, Link, useNavigation } from "react-router";

import { card, FieldError, inputClass, Notice, PageHeading, primaryButton, secondaryButton } from "~/components/admin-ui";
import { PhoneAlerts } from "~/components/phone-alerts";
import { Toggle } from "~/components/toggle";
import { servicesContext } from "~/context";
import { alertsFor, nextTime, parseTime, readAlertSettings, timeValue, UPDATE_TIMES_MAX, type AdminAlert } from "~/lib/admin-alerts";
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
  const [settings, { zone }, signature] = await Promise.all([
    getAlertSettings(db, viewer),
    getViewerZone(db, viewer, request.headers.get("Cookie")),
    canInbox ? getSignature(db, viewer) : null,
  ]);
  const pushKey = privileges.has("organizing") ? pushPublicKey(services.settings.pushKey) : null;
  return { pushKey, settings, alerts: alertsFor(privileges), zone: zoneName(zone), email: services.viewer!.email, canInbox, signature: signature ?? "" };
}

type ActionData = { saved?: "emails" | "signature"; emailsError?: string; signatureError?: string; signature?: string };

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

/** The viewer's own settings: what the console emails them about, and their signature. */
export default function SettingsPage({ loaderData, actionData }: Route.ComponentProps) {
  const { pushKey, settings, alerts, zone, email, canInbox, signature } = loaderData;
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
      {actionData?.saved === "emails" && <Notice>Saved what you&apos;re emailed about.</Notice>}
      {actionData?.saved === "signature" && <Notice>Signature saved.</Notice>}

      {pushKey && <PhoneAlerts pushKey={pushKey} />}

      <section className={`${card} mb-6`} aria-labelledby="emails-heading">
        <h2 id="emails-heading" className="text-lg font-semibold">Email notifications</h2>
        <p className="mt-1 text-sm">
          Sent to {email}. For mentions, comments and replies in Community Discussions, use your <Link to="/members/settings" className="underline">Members area settings</Link>.
        </p>
        <Form method="post" className="mt-4">
          <fieldset>
            <legend className="font-medium">How would you like to hear?</legend>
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

          {/* Hidden, not left out, while updates are scheduled, so the choices are kept for switching back. */}
          <div hidden={scheduled} className="mt-5">
            <h3 className="font-medium">Email me when</h3>
            {groups.map((group) => (
              <fieldset key={group} className="mt-3">
                <legend className="text-sm font-semibold opacity-80">{group}</legend>
                <ul>
                  {alerts.filter((a) => a.group === group).map((alert) => (
                    <li key={alert.key} className="border-b border-brand-e2e8e9 last:border-0 dark:border-brand-1c3238">
                      <label className="flex cursor-pointer items-start justify-between gap-4 py-2.5">
                        <span>
                          {alert.label}
                          {alert.help && <span className="block text-sm opacity-80">{alert.help}</span>}
                        </span>
                        <Toggle name="alert" value={alert.key} defaultChecked={(settings.alerts as string[]).includes(alert.key)} />
                      </label>
                    </li>
                  ))}
                </ul>
              </fieldset>
            ))}
          </div>

          <button type="submit" name="intent" value="emails" disabled={busy} className={`${primaryButton} mt-5`}>Save</button>
        </Form>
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
