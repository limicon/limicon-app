import { useEffect, useState } from "react";
import { Form, useLocation, useNavigation } from "react-router";

import { Badge, primaryButton } from "~/components/admin-ui";
import { CheckboxDropdown } from "~/components/checkbox-dropdown";
import { RemoveRoleDialog } from "~/components/remove-role-dialog";
import { ADMIN_ROLE, ADMIN_TEAMS, type AdminTeam } from "~/lib/admin-roles";

type RoleOption = { key: string; name: string };

/**
 * A dropdown of the admin teams, any number of which can be ticked. A dropdown rather than bare
 * checkboxes, so a stray click changes nothing. The hidden field says the form has it (`readTeams`).
 */
export function TeamsDropdown({ person, current, inline }: { person?: string; current: string[]; inline?: boolean }) {
  return (
    <div className="w-60 max-w-full">
      <input type="hidden" name="teams" value="1" />
      <CheckboxDropdown name="team" label={person ? `Teams for ${person}` : "Teams"} emptyText="No team" inline={inline}
        options={ADMIN_TEAMS.map((t) => ({ value: t.key, label: t.name }))} defaultValues={current} />
    </div>
  );
}

/** A person's roles as badges, Admin first, with the admin teams they're on. "Member" when they hold none. */
export function RoleBadges({ current, teams, roles }: { current: string[]; teams: AdminTeam[]; roles: RoleOption[] }) {
  const held = roles.filter((r) => current.includes(r.key));
  if (!held.length) return <span className="opacity-75">Member</span>;
  return (
    <span className="inline-flex flex-wrap gap-1">
      {held.map((r) => (
        <Badge key={r.key} tone={r.key === ADMIN_ROLE ? "amber" : "blue"}>{r.name}</Badge>
      ))}
      {ADMIN_TEAMS.filter((t) => teams.includes(t.key)).map((t) => <Badge key={t.key} tone="gray">{t.name}</Badge>)}
    </span>
  );
}

/**
 * A checkbox per role, for an admin to set what a person holds; their privileges add up. Admin
 * can be given to anyone but only removed by the person themselves, so for anyone else it stays
 * ticked. Under Admin, while it's ticked, is a dropdown of its teams. Saving with a role
 * unticked first asks why (`RemoveRoleDialog`); leaving a team doesn't. `compact` folds the
 * boxes under the person's badges, for a table row.
 */
export function RolePicker({
  profileId,
  person,
  current,
  teams,
  roles,
  isSelf,
  compact = false,
}: {
  profileId: string;
  /** The person's name or email, for the removal dialog. */
  person: string;
  current: string[];
  /** The admin teams the person is on. */
  teams: AdminTeam[];
  roles: RoleOption[];
  isSelf: boolean;
  compact?: boolean;
}) {
  const busy = useNavigation().state !== "idle";
  // A saved change comes back as a new page, which starts the boxes and their Save button afresh
  // and closes the row's box. A refused save returns no new page, so the box stays open beside the problem.
  const pageKey = useLocation().key;
  const [changed, setChanged] = useState(false);
  const [removing, setRemoving] = useState<string[]>([]);
  const [adminTicked, setAdminTicked] = useState(current.includes(ADMIN_ROLE));
  useEffect(() => {
    setChanged(false);
    setRemoving([]);
    setAdminTicked(current.includes(ADMIN_ROLE));
  }, [pageKey]);
  const lockedAdmin = current.includes(ADMIN_ROLE) && !isSelf;
  const form = (
    <Form
      method="post"
      className="grid grid-cols-1 gap-2"
      key={`${current.join(",")} ${teams.join(",")} ${pageKey}`}
      onChange={() => setChanged(true)}
      onSubmit={(event) => {
        // Removing a role needs a reason: Save opens the dialog, and its Remove sends the form.
        if (removing.length) {
          setRemoving([]);
          return;
        }
        const ticked = new FormData(event.currentTarget).getAll("role");
        const unticked = current.filter((k) => !ticked.includes(k));
        if (unticked.length) {
          event.preventDefault();
          setRemoving(unticked.map((k) => roles.find((r) => r.key === k)?.name ?? k));
        }
      }}
    >
      <input type="hidden" name="intent" value="set-roles" />
      <input type="hidden" name="profileId" value={profileId} />
      {/* A disabled box doesn't post, so a locked Admin role posts here instead. */}
      {lockedAdmin && <input type="hidden" name="role" value={ADMIN_ROLE} />}
      <fieldset className="grid min-w-0 grid-cols-1 gap-1">
        <legend className="sr-only">Roles</legend>
        {roles.map((r) => {
          const locked = r.key === ADMIN_ROLE && lockedAdmin;
          return (
            <div key={r.key} className="grid grid-cols-1 gap-1">
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" name="role" value={r.key} defaultChecked={current.includes(r.key)} disabled={locked} className="size-4"
                  onChange={r.key === ADMIN_ROLE ? (event) => setAdminTicked(event.target.checked) : undefined} />
                {r.name}
                {locked && <span className="text-xs opacity-70">(only they can remove it)</span>}
              </label>
              {r.key === ADMIN_ROLE && adminTicked && <div className="ml-6"><TeamsDropdown current={teams} inline /></div>}
            </div>
          );
        })}
      </fieldset>
      <div>
        <button type="submit" disabled={busy || !changed} className={`${primaryButton} px-3 py-1 text-sm`}>Save roles</button>
      </div>
      <RemoveRoleDialog open={removing.length > 0} onClose={() => setRemoving([])} person={person} roleNames={removing} busy={busy} />
    </Form>
  );
  if (!compact) return form;
  return (
    <details key={pageKey}>
      <summary className="flex cursor-pointer list-none flex-wrap items-center gap-2 [&::-webkit-details-marker]:hidden">
        <RoleBadges current={current} teams={teams} roles={roles} />
        <span className="text-xs underline">Change</span>
      </summary>
      <div className="mt-2 min-w-60 rounded-lg border border-brand-c9dadc bg-white p-3 dark:border-brand-24363b dark:bg-brand-12201f">{form}</div>
    </details>
  );
}
