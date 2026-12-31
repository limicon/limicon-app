/**
 * Saving and listing Co-Creation Meeting Input (app/lib/co-creation.ts). Nothing here checks who is
 * asking: members' own suggestions come from the Members area, and only admins list them.
 */
import type { Db } from "~/lib/db.server";
import { storedAnswers, type AddedAnswer } from "~/lib/form-builder";
import { isCurrentMember } from "~/lib/profiles.server";

export type CoCreationSuggestion = {
  id: string;
  body: string;
  /** Answers to questions admins added. */
  added: AddedAnswer[];
  createdAt: Date;
  /** Null once their account is deleted. */
  profileId: string | null;
  name: string | null;
  /** Whether their page in the Members area opens. */
  hasProfile: boolean;
  /** When an admin checked it off as talked about at a meeting, and who, until their account is deleted. */
  discussedAt: Date | null;
  discussedByName: string | null;
};

export async function addSuggestion(sql: Db, args: { editionId: number; userId: string; body: string; added?: AddedAnswer[] }): Promise<void> {
  await sql`
    insert into public.co_creation_submissions (edition_id, profile_id, body, added_answers)
    values (${args.editionId}, ${args.userId}, ${args.body}, ${sql.json((args.added ?? []) as never)})
  `;
}

/** Everything members sent for this edition's meetings, newest first; the ones talked about by when they were checked off. */
export async function listSuggestions(sql: Db, editionId: number): Promise<CoCreationSuggestion[]> {
  const rows = await sql<(Omit<CoCreationSuggestion, "added"> & { added: unknown })[]>`
    select c.id, c.body, c.added_answers as added, c.created_at as "createdAt", c.profile_id as "profileId",
           coalesce(nullif(trim(concat_ws(' ', p.first_name, p.last_name)), ''), case when p.id is not null then 'A member' end) as name,
           p.id is not null and ${sql.unsafe(isCurrentMember("p"))} as "hasProfile",
           c.discussed_at as "discussedAt", nullif(trim(concat_ws(' ', a.first_name, a.last_name)), '') as "discussedByName"
    from public.co_creation_submissions c left join public.profiles p on p.id = c.profile_id
    left join public.profiles a on a.id = c.discussed_by
    where c.edition_id = ${editionId}
    order by c.discussed_at desc nulls first, c.created_at desc, c.id
  `;
  return rows.map((row) => ({ ...row, added: storedAnswers(row.added) }));
}

/** How many are still to be talked about at a meeting. */
export async function countWaitingSuggestions(sql: Db, editionId: number): Promise<number> {
  const [row] = await sql<{ count: number }[]>`
    select count(*)::int as count from public.co_creation_submissions where edition_id = ${editionId} and discussed_at is null
  `;
  return row!.count;
}

/** Checks a suggestion off, or takes the check back. One already checked off keeps who did it and when. */
export async function setDiscussed(sql: Db, args: { id: string; adminId: string; discussed: boolean }): Promise<void> {
  await (args.discussed
    ? sql`update public.co_creation_submissions set discussed_at = now(), discussed_by = ${args.adminId} where id = ${args.id} and discussed_at is null`
    : sql`update public.co_creation_submissions set discussed_at = null, discussed_by = null where id = ${args.id}`);
}
