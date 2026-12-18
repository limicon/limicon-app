import { data, Form, Link, redirect, useNavigation } from "react-router";

import { card, dangerButton, FieldError, inputClass, Notice, primaryButton, secondaryButton } from "~/components/admin-ui";
import { ConfirmButton } from "~/components/confirm-button";
import { InboxSettingsTabs } from "~/components/inbox-settings-tabs";
import { RecipientInput } from "~/components/recipient-input";
import { servicesContext } from "~/context";
import { isUuid } from "~/lib/admin.server";
import { ADMIN_TEAMS } from "~/lib/admin-roles";
import { checkGroupName, GROUP_MAX, GROUP_NAME, peopleCount } from "~/lib/inbox-groups";
import { addToGroup, deleteGroup, getGroup, listGroupPeople, removeFromGroup, renameGroup } from "~/lib/inbox-groups.server";
import { normalizeEmail } from "~/lib/validation";
import type { Route } from "./+types/inbox-group";

export function meta({ loaderData }: Route.MetaArgs) {
  return [{ title: `${loaderData?.group.name ?? "Group"} · Groups · Admin · Limicon` }];
}

export async function loader({ context, params, request }: Route.LoaderArgs) {
  const services = context.get(servicesContext);
  const db = services.db();
  const group = isUuid(params.groupId) ? await getGroup(db, params.groupId) : null;
  if (!group) throw data("No such group", { status: 404 });
  const [people, privileges] = await Promise.all([listGroupPeople(db, group.id), services.privileges()]);
  return { group, people, isAdmin: privileges.has("admin"), done: new URL(request.url).searchParams.get("done") };
}

type ActionData = { addError?: string; email?: string; nameError?: string; name?: string };

/** Changes a group. Only admins do: whoever is in one gets the email sent to it. */
export async function action({ context, params, request }: Route.ActionArgs) {
  const services = context.get(servicesContext);
  const db = services.db();
  if (!(await services.privileges()).has("admin")) throw data("Only admins can change groups", { status: 403 });
  const group = isUuid(params.groupId) ? await getGroup(db, params.groupId) : null;
  if (!group) throw data("No such group", { status: 404 });
  const here = `/admin/inbox/settings/groups/${group.id}`;
  const form = await request.formData();
  if (group.team && form.get("intent") !== "rename") {
    throw data("This group follows the team. Change who's on it on the Team page.", { status: 409 });
  }

  switch (form.get("intent")) {
    case "add": {
      const typed = String(form.get("email") ?? "").trim();
      const email = normalizeEmail(typed);
      if (!email) return data<ActionData>({ addError: typed ? "Enter an email address such as name@example.com." : "Enter who to add.", email: typed }, { status: 400 });
      const result = await addToGroup(db, group.id, email);
      if (result === "already") return data<ActionData>({ addError: "They're already in this group.", email }, { status: 409 });
      if (result === "full") return data<ActionData>({ addError: `A group holds up to ${GROUP_MAX} people. For a bigger list, send a campaign.`, email }, { status: 409 });
      if (result === "deactivated") return data<ActionData>({ addError: "That account is deactivated, so it can't get email.", email }, { status: 409 });
      throw redirect(`${here}?done=added`);
    }
    case "remove":
      await removeFromGroup(db, group.id, String(form.get("person") ?? ""));
      throw redirect(`${here}?done=removed`);
    case "rename": {
      const checked = checkGroupName(form.get("name"));
      if (!checked.ok) return data<ActionData>({ nameError: checked.error, name: checked.name }, { status: 400 });
      const result = await renameGroup(db, group.id, checked.name);
      if (result === "duplicate") return data<ActionData>({ nameError: "There's already a group with that name.", name: checked.name }, { status: 409 });
      if (result === "not-found") throw data("No such group", { status: 404 });
      throw redirect(`${here}?done=renamed`);
    }
    case "delete":
      await deleteGroup(db, group.id);
      throw redirect("/admin/inbox/settings/groups?deleted");
    default:
      throw data("Unknown action", { status: 400 });
  }
}

const doneMessages: Record<string, string> = {
  created: "Group created. Add people to it below.",
  added: "Added.",
  removed: "Removed.",
  renamed: "Renamed.",
};

/** One group: who's in it, adding and taking out people, its name, and deleting it. */
export default function InboxGroupPage({ loaderData, actionData }: Route.ComponentProps) {
  const { group, people, isAdmin, done } = loaderData;
  const busy = useNavigation().state !== "idle";
  const teamName = ADMIN_TEAMS.find((t) => t.key === group.team)?.name;
  return (
    <>
      <InboxSettingsTabs />
      <Link to="/admin/inbox/settings/groups" className={secondaryButton}>← All groups</Link>
      <h2 className="mt-4 mb-4 text-2xl font-semibold">{group.name} <span className="text-base font-normal opacity-75">{peopleCount(people.length)}</span></h2>
      {!actionData && done && doneMessages[done] && <Notice>{doneMessages[done]}</Notice>}

      <section className={`${card} mb-6 max-w-3xl`} aria-labelledby="people-heading">
        <h3 id="people-heading" className="text-lg font-semibold">People</h3>
        {group.team && (
          <p className="mt-1 text-sm">
            These are the admins ticked as {teamName}, kept up to date for you.
            {isAdmin && <> Change who&apos;s on it under Admin on the <Link to="/admin/team" className="underline">Team</Link> page.</>}
          </p>
        )}
        {isAdmin && !group.team && (
          // Keyed by who's in it, so the box empties once someone is added.
          <Form key={people.length} method="post" noValidate className="mt-4">
            <label htmlFor="add-person" className="text-sm font-medium">Add someone</label>
            <div className="flex flex-wrap items-center gap-2">
              <div className="min-w-0 flex-1 basis-64">
                <RecipientInput id="add-person" name="email" groups={false} defaultValue={actionData?.email} invalid={!!actionData?.addError}
                  describedBy={actionData?.addError ? "add-person-error" : "add-person-help"} />
              </div>
              <button type="submit" name="intent" value="add" disabled={busy} className={`${primaryButton} mt-1`}>Add</button>
            </div>
            {!actionData?.addError && <p id="add-person-help" className="mt-1 text-xs opacity-75">Type a name to pick a member or someone on the mailing list, or any email address.</p>}
            <FieldError id="add-person-error" message={actionData?.addError} />
          </Form>
        )}
        {people.length === 0 ? (
          <p className="mt-4">Nobody is in this group yet.</p>
        ) : (
          <ul className="mt-4">
            {people.map((p) => (
              <li key={p.key} className="flex items-center justify-between gap-4 border-b border-brand-e2e8e9 py-2 last:border-0 dark:border-brand-1c3238">
                <span className="min-w-0 break-words">
                  {p.name ? <><span className="font-medium">{p.name}</span> <span className="text-sm opacity-75">{p.email}</span></> : p.email}
                </span>
                {isAdmin && !group.team && (
                  <Form method="post">
                    <input type="hidden" name="person" value={p.key} />
                    <ConfirmButton name="intent" value="remove" disabled={busy} className={dangerButton} aria-label={`Remove ${p.name ?? p.email}`}
                      message={`Remove ${p.name ?? p.email} from ${group.name}?`}>
                      Remove
                    </ConfirmButton>
                  </Form>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>

      {isAdmin && (
        <section className={`${card} max-w-3xl`} aria-labelledby="name-heading">
          <h3 id="name-heading" className="mb-3 text-lg font-semibold">Name</h3>
          <Form method="post" noValidate>
            <label htmlFor="rename-group" className="sr-only">Group name</label>
            <div className="flex flex-wrap gap-2">
              <input id="rename-group" name="name" maxLength={GROUP_NAME.max} defaultValue={actionData?.name ?? group.name} autoComplete="off"
                aria-invalid={!!actionData?.nameError} aria-describedby={actionData?.nameError ? "rename-group-error" : undefined} className={`${inputClass} min-w-0 flex-1 basis-64`} />
              <button type="submit" name="intent" value="rename" disabled={busy} className={secondaryButton}>Rename</button>
              {!group.team && <ConfirmButton name="intent" value="delete" disabled={busy} className={dangerButton} message={`Delete the group ${group.name}? The people in it keep their accounts, and emails already sent to it stay.`}>
                Delete group
              </ConfirmButton>}
            </div>
            <FieldError id="rename-group-error" message={actionData?.nameError} />
          </Form>
        </section>
      )}
      {!isAdmin && <p className="text-sm">Only admins can create or change groups.</p>}
    </>
  );
}
