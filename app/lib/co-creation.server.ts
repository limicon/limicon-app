/**
 * Saving and listing Co-Creation Meeting Input (app/lib/co-creation.ts). Nothing here checks who is
 * asking: members' own suggestions come from the Members area, and only admins list them.
 */
import type { Db } from "~/lib/db.server";
import { isCurrentMember } from "~/lib/profiles.server";

export type CoCreationSubmission = {
  id: string;
  body: string;
  createdAt: Date;
  /** Null once their account is deleted. */
  profileId: string | null;
  name: string | null;
  /** Whether their page in the Members area opens. */
  hasProfile: boolean;
};

export async function addSuggestion(sql: Db, args: { editionId: number; userId: string; body: string }): Promise<void> {
  await sql`
    insert into public.co_creation_submissions (edition_id, profile_id, body)
    values (${args.editionId}, ${args.userId}, ${args.body})
  `;
}

/** Everything members sent for this edition's meetings, newest first. */
export async function listSuggestions(sql: Db, editionId: number): Promise<CoCreationSubmission[]> {
  return sql<CoCreationSubmission[]>`
    select c.id, c.body, c.created_at as "createdAt", c.profile_id as "profileId",
           coalesce(nullif(trim(concat_ws(' ', p.first_name, p.last_name)), ''), case when p.id is not null then 'A member' end) as name,
           p.id is not null and ${sql.unsafe(isCurrentMember("p"))} as "hasProfile"
    from public.co_creation_submissions c left join public.profiles p on p.id = c.profile_id
    where c.edition_id = ${editionId}
    order by c.created_at desc, c.id
  `;
}
