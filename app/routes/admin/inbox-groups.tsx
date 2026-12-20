import { data, Form, Link, redirect, useNavigation } from "react-router";

import { card, FieldError, inputClass, Notice, primaryButton } from "~/components/admin-ui";
import { InboxSettingsTabs } from "~/components/inbox-settings-tabs";
import { servicesContext } from "~/context";
import { checkGroupName, GROUP_NAME, peopleCount } from "~/lib/inbox-groups";
import { createGroup, listGroups } from "~/lib/inbox-groups.server";
import type { Route } from "./+types/inbox-groups";

export function meta({}: Route.MetaArgs) {
  return [{ title: "Groups · Inbox settings · Admin · Limicon" }];
}

export async function loader({ context, request }: Route.LoaderArgs) {
  const services = context.get(servicesContext);
  const [groups, privileges] = await Promise.all([listGroups(services.db()), services.privileges()]);
  return { groups, isAdmin: privileges.has("admin"), deleted: new URL(request.url).searchParams.has("deleted") };
}

/** Makes a group. Only admins change groups: whoever is in one gets the email sent to it. */
export async function action({ context, request }: Route.ActionArgs) {
  const services = context.get(servicesContext);
  if (!(await services.privileges()).has("admin")) throw data("Only admins can change groups", { status: 403 });
  const checked = checkGroupName((await request.formData()).get("name"));
  if (!checked.ok) return data({ name: checked.name, error: checked.error }, { status: 400 });
  const group = await createGroup(services.db(), checked.name, services.viewer!.userId);
  if (group === "duplicate") return data({ name: checked.name, error: "There's already a group with that name." }, { status: 409 });
  throw redirect(`/admin/inbox/settings/groups/${group.id}?done=created`);
}

/** Settings → Groups: every group the To box offers, and making a new one. */
export default function InboxGroupsPage({ loaderData, actionData }: Route.ComponentProps) {
  const { groups, isAdmin, deleted } = loaderData;
  const busy = useNavigation().state !== "idle";
  return (
    <>
      <InboxSettingsTabs />
      {deleted && <Notice>Group deleted. Emails already sent to it are still in the inbox.</Notice>}

      <section className={`${card} mb-6 max-w-3xl`} aria-labelledby="groups-heading">
        <h2 id="groups-heading" className="text-lg font-semibold">Groups</h2>
        <p className="mt-1 mb-4 max-w-[68ch] text-sm">
          These are the same for everyone who uses the team inbox. Start typing a group&apos;s name in an email&apos;s To box to send to everyone in it. Each person gets their own email, so nobody sees the others&apos; addresses.
        </p>
        <ul>
          {groups.map((g) => (
            <li key={g.id} className="border-b border-brand-e2e8e9 last:border-0 dark:border-brand-1c3238">
              <Link to={`/admin/inbox/settings/groups/${g.id}`} className="flex items-baseline justify-between gap-4 rounded-lg px-3 py-3 hover:bg-black/5 dark:hover:bg-white/10">
                <span className="font-semibold">{g.name}</span>
                <span className="text-sm opacity-80">{peopleCount(g.people)}</span>
              </Link>
            </li>
          ))}
        </ul>
      </section>

      {isAdmin ? (
        <section className={`${card} max-w-3xl`} aria-labelledby="new-group-heading">
          <h2 id="new-group-heading" className="mb-3 text-lg font-semibold">Create a group</h2>
          <Form method="post" noValidate>
            <label htmlFor="group-name" className="text-sm font-medium">Name</label>
            <div className="mt-1 flex flex-wrap gap-2">
              <input id="group-name" name="name" maxLength={GROUP_NAME.max} defaultValue={actionData?.name} autoComplete="off"
                aria-invalid={!!actionData?.error} aria-describedby={actionData?.error ? "group-name-error" : undefined} className={`${inputClass} min-w-0 flex-1 basis-64`} />
              <button type="submit" disabled={busy} className={primaryButton}>Create group</button>
            </div>
            <FieldError id="group-name-error" message={actionData?.error} />
          </Form>
        </section>
      ) : (
        <p className="text-sm">Only admins can create or change groups.</p>
      )}
    </>
  );
}
