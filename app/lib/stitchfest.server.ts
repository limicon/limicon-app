/**
 * Stitchfest's event details and members' applications (docs/feature-stitchfest.md). Nothing here
 * checks who is asking: the console's pages check the `settings` privilege first, and the
 * members' pages are open only to the Members area.
 */
import type { Db } from "~/lib/db.server";
import { storedAnswers, type AddedAnswer } from "~/lib/form-builder";
import { cleanRichText, type RichDoc } from "~/lib/rich-text";
import type { Application, ApplicationStatus, StitchfestTimes } from "~/lib/stitchfest";
import { isUuid } from "~/lib/uuid";

export type StitchfestEvent = StitchfestTimes & { description: RichDoc | null };

/** An approved application, as members see it. */
export type Stitch = {
  id: string;
  title: string;
  description: string;
  imageKey: string | null;
  lookingFor: string[];
  lookingForOther: string | null;
  projectLink: string | null;
  profileId: string;
  name: string;
  avatarKey: string | null;
};

/** An application as admins see it. */
export type StitchApplication = Stitch & {
  email: string | null;
  added: AddedAnswer[];
  status: ApplicationStatus;
  createdAt: Date;
  decidedAt: Date | null;
  decidedBy: string | null;
};

export async function getStitchfestEvent(sql: Db, editionId: number): Promise<StitchfestEvent> {
  const [row] = await sql<(StitchfestTimes & { description: unknown })[]>`
    select starts_at as "startsAt", ends_at as "endsAt", time_zone as "timeZone", description
    from public.stitchfest_events where edition_id = ${editionId}
  `;
  return row ? { ...row, description: cleanRichText(row.description) } : { startsAt: null, endsAt: null, timeZone: null, description: null };
}

export async function saveStitchfestEvent(sql: Db, editionId: number, v: StitchfestEvent, by: string) {
  await sql`
    insert into public.stitchfest_events (edition_id, starts_at, ends_at, time_zone, description, updated_by)
    values (${editionId}, ${v.startsAt}, ${v.endsAt}, ${v.timeZone}, ${v.description ? sql.json(v.description as never) : null}, ${by})
    on conflict (edition_id) do update set
      starts_at = excluded.starts_at, ends_at = excluded.ends_at, time_zone = excluded.time_zone,
      description = excluded.description, updated_by = excluded.updated_by, updated_at = now()
  `;
}

export async function addStitchApplication(sql: Db, editionId: number, profileId: string, v: Application, added: AddedAnswer[]) {
  await sql`
    insert into public.stitchfest_applications
      (edition_id, profile_id, title, image_key, description, looking_for, looking_for_other, project_link, added_answers)
    values (${editionId}, ${profileId}, ${v.title}, ${v.imageKey}, ${v.description}, ${v.lookingFor}::text[], ${v.lookingForOther},
            ${v.projectLink}, ${sql.json(added as never)})
  `;
}

const stitch = (sql: Db) => sql`
  a.id, a.title, a.description, a.image_key as "imageKey", a.looking_for as "lookingFor", a.looking_for_other as "lookingForOther", a.project_link as "projectLink", p.id as "profileId",
  coalesce(nullif(trim(concat_ws(' ', p.first_name, p.last_name)), ''), 'A member') as name, p.avatar_key as "avatarKey"
`;

/** The approved applications, newest first, without those of people whose accounts are deactivated. */
export async function listStitches(sql: Db, editionId: number): Promise<Stitch[]> {
  return sql<Stitch[]>`
    select ${stitch(sql)}
    from public.stitchfest_applications a join public.profiles p on p.id = a.profile_id
    where a.edition_id = ${editionId} and a.status = 'approved' and p.deactivated_at is null
    order by a.created_at desc, a.id
  `;
}

/** The titles of the member's own applications that admins haven't decided on yet. */
export async function listOwnWaiting(sql: Db, editionId: number, profileId: string): Promise<{ id: string; title: string }[]> {
  return sql<{ id: string; title: string }[]>`
    select id, title from public.stitchfest_applications
    where edition_id = ${editionId} and profile_id = ${profileId} and status = 'pending'
    order by created_at
  `;
}

/** Every application, newest first, with who sent it and who decided on it. */
export async function listStitchApplications(sql: Db, editionId: number): Promise<StitchApplication[]> {
  const rows = await sql<(Omit<StitchApplication, "added"> & { added: unknown })[]>`
    select ${stitch(sql)}, u.email, a.added_answers as added,
           a.status, a.created_at as "createdAt", a.decided_at as "decidedAt",
           coalesce(nullif(trim(concat_ws(' ', d.first_name, d.last_name)), ''), du.email) as "decidedBy"
    from public.stitchfest_applications a
    join public.profiles p on p.id = a.profile_id
    left join auth.users u on u.id = p.id
    left join public.profiles d on d.id = a.decided_by
    left join auth.users du on du.id = d.id
    where a.edition_id = ${editionId}
    order by a.created_at desc, a.id
  `;
  return rows.map((row) => ({ ...row, added: storedAnswers(row.added) }));
}

/** How many applications there are, and how many wait for an admin. */
export async function countStitchApplications(sql: Db, editionId: number): Promise<{ total: number; pending: number }> {
  const [row] = await sql<{ total: number; pending: number }[]>`
    select count(*)::int as total, (count(*) filter (where status = 'pending'))::int as pending
    from public.stitchfest_applications where edition_id = ${editionId}
  `;
  return row!;
}

/** Approves or declines an application. Returns false when this edition has no such application. */
export async function decideStitchApplication(sql: Db, editionId: number, id: unknown, status: "approved" | "declined", by: string): Promise<boolean> {
  if (!isUuid(id)) return false;
  const rows = await sql`
    update public.stitchfest_applications set status = ${status}, decided_by = ${by}, decided_at = now()
    where id = ${id as string} and edition_id = ${editionId}
    returning id
  `;
  return rows.length > 0;
}
