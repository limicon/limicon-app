import { data, Form, Link, useNavigation } from "react-router";

import { CheckboxDropdown } from "~/components/checkbox-dropdown";
import { card, Notice, primaryButton } from "~/components/admin-ui";
import { InboxSettingsTabs } from "~/components/inbox-settings-tabs";
import { servicesContext } from "~/context";
import { INBOX_TOPICS, isTopic } from "~/lib/inbox";
import { getTopicWatchers, listInboxAdmins, saveTopicWatchers } from "~/lib/inbox.server";
import type { Route } from "./+types/inbox-settings";

export function meta({}: Route.MetaArgs) {
  return [{ title: "Inbox settings · Admin · Limicon" }];
}

export async function loader({ context }: Route.LoaderArgs) {
  const services = context.get(servicesContext);
  const db = services.db();
  const viewer = services.viewer!.userId;
  const [admins, watchers] = await Promise.all([listInboxAdmins(db), getTopicWatchers(db)]);
  return { admins, watchers, viewer };
}

type ActionData = { saved?: "watchers" };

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
  throw data("Unknown action", { status: 400 });
}

/** Who watches which subject. */
export default function InboxSettingsPage({ loaderData, actionData }: Route.ComponentProps) {
  const { admins, watchers, viewer } = loaderData;
  const busy = useNavigation().state !== "idle";
  const adminOptions = admins
    .map((a) => ({ value: a.id, label: a.id === viewer ? `${a.name} (me)` : a.name }))
    .sort((a, b) => a.label.localeCompare(b.label, undefined, { sensitivity: "base" }));

  return (
    <>
      <InboxSettingsTabs />
      {actionData?.saved === "watchers" && <Notice>Saved who sees which subjects.</Notice>}

      <section className={`${card} mb-6`} aria-labelledby="watchers-heading">
        <h2 id="watchers-heading" className="text-lg font-semibold">Who sees which subjects</h2>
        <p className="mt-1 mb-4 max-w-[68ch] text-sm">
          Open each subject&apos;s list and tick the admins who look after it. Until someone owns an email, it shows in the inbox of everyone ticked for its subject; the first to reply, save a reply draft or
          click Assign to me owns it, and from then on it shows only to them and anyone who replied or was forwarded it. A subject with one admin ticked goes straight to them. Anyone can still click
          View all emails. An admin with nothing ticked sees every unassigned email.
        </p>
        <p className="mb-4 max-w-[68ch] text-sm">Emails filed under Admin aren&apos;t listed here: every admin sees them, and nobody else can.</p>
        {admins.length === 0 ? (
          <p>Nobody can open the inbox yet.</p>
        ) : (
          <Form method="post">
            <ul className="max-w-3xl">
              {INBOX_TOPICS.map((t) => (
                <li key={t.value} className="grid gap-2 border-b border-brand-e2e8e9 py-3 last:border-0 sm:grid-cols-[minmax(8rem,1fr)_minmax(14rem,1.5fr)] sm:items-center dark:border-brand-1c3238">
                  <span className="text-sm">
                    {t.value === "other" ? (
                      <>Other emails <span className="block text-xs opacity-75">Not from the contact form</span></>
                    ) : (
                      <>Contact Form: {t.label}</>
                    )}
                  </span>
                  <CheckboxDropdown name="watch" label={`Admins who see ${t.label}`} emptyText="No admins ticked"
                    options={adminOptions.map((a) => ({ value: `${t.value}:${a.value}`, label: a.label }))}
                    defaultValues={(watchers[t.value] ?? []).map((id) => `${t.value}:${id}`)} />
                </li>
              ))}
            </ul>
            <button type="submit" name="intent" value="watchers" disabled={busy} className={`${primaryButton} mt-4`}>Save</button>
          </Form>
        )}
      </section>

      <p className="text-sm">Your signature is in your own <Link to="/admin/settings#signature" className="underline">Settings</Link>.</p>
    </>
  );
}
