import { data, Form, useNavigation } from "react-router";

import { card, FieldError, inputClass, Notice, primaryButton } from "~/components/admin-ui";
import { servicesContext } from "~/context";
import { INBOX_LIMITS, INBOX_TOPICS, isTopic } from "~/lib/inbox";
import { getSignature, getTopicWatchers, listInboxAdmins, saveSignature, saveTopicWatchers } from "~/lib/inbox.server";
import type { Route } from "./+types/inbox-settings";

export function meta({}: Route.MetaArgs) {
  return [{ title: "Inbox settings · Admin · Limicon" }];
}

export async function loader({ context }: Route.LoaderArgs) {
  const services = context.get(servicesContext);
  const db = services.db();
  const viewer = services.viewer!.userId;
  const [admins, watchers, signature] = await Promise.all([listInboxAdmins(db), getTopicWatchers(db), getSignature(db, viewer)]);
  return { admins, watchers, signature: signature ?? "", viewer };
}

type ActionData = { saved?: "watchers" | "signature"; signatureError?: string; signature?: string };

export async function action({ context, request }: Route.ActionArgs) {
  const services = context.get(servicesContext);
  const db = services.db();
  const form = await request.formData();
  const intent = form.get("intent");
  if (intent === "watchers") {
    const admins = new Set((await listInboxAdmins(db)).map((a) => a.id));
    // Each box is "<topic>:<profile id>".
    const pairs = form
      .getAll("watch")
      .filter((v): v is string => typeof v === "string")
      .map((v) => ({ topic: v.slice(0, v.indexOf(":")), profileId: v.slice(v.indexOf(":") + 1) }))
      .filter((p) => isTopic(p.topic) && admins.has(p.profileId));
    await saveTopicWatchers(db, pairs);
    return data<ActionData>({ saved: "watchers" });
  }
  if (intent === "signature") {
    const body = String(form.get("signature") ?? "").replace(/\r\n/g, "\n").trim();
    if (body.length > INBOX_LIMITS.signature) {
      return data<ActionData>({ signatureError: `Keep your signature under ${INBOX_LIMITS.signature} characters.`, signature: body }, { status: 400 });
    }
    await saveSignature(db, services.viewer!.userId, body);
    return data<ActionData>({ saved: "signature" });
  }
  throw data("Unknown action", { status: 400 });
}

/** Who watches which subject, and the viewer's own signature. */
export default function InboxSettingsPage({ loaderData, actionData }: Route.ComponentProps) {
  const { admins, watchers, signature, viewer } = loaderData;
  const busy = useNavigation().state !== "idle";

  return (
    <>
      <h1 className="mb-6 text-3xl font-semibold">Inbox settings</h1>
      {actionData?.saved === "watchers" && <Notice>Saved who sees which subjects.</Notice>}
      {actionData?.saved === "signature" && <Notice>Signature saved.</Notice>}

      <section className={`${card} mb-6`} aria-labelledby="watchers-heading">
        <h2 id="watchers-heading" className="text-lg font-semibold">Who sees which subjects</h2>
        <p className="mt-1 mb-4 max-w-[68ch] text-sm">
          Tick the admins who look after each contact form subject. Until someone owns an email, it shows in the inbox of everyone ticked for its subject; the first to reply, save a reply draft or
          click Assign to me owns it, and from then on it shows only to them and anyone who replied or was forwarded it. A subject with one admin ticked goes straight to them. Anyone can still click
          View all emails. An admin with nothing ticked sees every unassigned email.
        </p>
        {admins.length === 0 ? (
          <p>Nobody can open the inbox yet.</p>
        ) : (
          <Form method="post">
            <div className="overflow-x-auto">
              <table className="text-sm">
                <thead>
                  <tr className="border-b border-brand-c9dadc dark:border-brand-24363b">
                    <th scope="col" className="py-2 pr-6 text-left">Subject</th>
                    {admins.map((a) => (
                      <th key={a.id} scope="col" className="px-3 py-2 text-center font-semibold">{a.id === viewer ? `${a.name} (me)` : a.name}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {INBOX_TOPICS.map((t) => (
                    <tr key={t.value} className="border-b border-brand-e2e8e9 last:border-0 dark:border-brand-1c3238">
                      <th scope="row" className="py-2 pr-6 text-left font-normal">
                        {t.value === "other" ? (
                          <>Other emails <span className="block text-xs opacity-75">Not from the contact form</span></>
                        ) : (
                          <>Contact Form: {t.label}</>
                        )}
                      </th>
                      {admins.map((a) => (
                        <td key={a.id} className="px-3 py-2 text-center">
                          <input type="checkbox" name="watch" value={`${t.value}:${a.id}`} defaultChecked={watchers[t.value]?.includes(a.id) ?? false}
                            aria-label={`${a.name} sees ${t.label}`} className="size-4 accent-brand-15383f" />
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <button type="submit" name="intent" value="watchers" disabled={busy} className={`${primaryButton} mt-4`}>Save</button>
          </Form>
        )}
      </section>

      <section className={card} aria-labelledby="signature-heading">
        <h2 id="signature-heading" className="text-lg font-semibold">My signature</h2>
        <p className="mt-1 mb-3 text-sm">Added under each new email and reply you write here. You can change it in each email before sending.</p>
        <Form method="post">
          <label htmlFor="signature" className="sr-only">My signature</label>
          <textarea id="signature" name="signature" rows={5} maxLength={INBOX_LIMITS.signature} defaultValue={actionData?.signature ?? signature}
            placeholder={"Lauren\nLimicon Organizing Team"} aria-invalid={!!actionData?.signatureError}
            aria-describedby={actionData?.signatureError ? "signature-error" : undefined} className={`${inputClass} max-w-xl`} />
          <FieldError id="signature-error" message={actionData?.signatureError} />
          <div>
            <button type="submit" name="intent" value="signature" disabled={busy} className={`${primaryButton} mt-3`}>Save signature</button>
          </div>
        </Form>
      </section>
    </>
  );
}
