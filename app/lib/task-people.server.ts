/**
 * Who a task belongs to and whom its comments tag, as SQL (docs/feature-admin-console.md → Tasks).
 * Teams are read as they are now, so someone who joins one has everything given to it before.
 */
import type { Fragment } from "postgres";

import { ADMIN_ROLE } from "./admin-roles";
import type { Db } from "./db.server";

/** The teams `who`, a profile's id, is on now. */
const teamsOf = (db: Db, who: Fragment) =>
  db`coalesce((select a.teams from public.admin_permissions a where a.profile_id = ${who} and a.permission = ${ADMIN_ROLE}), '{}')`;

/** Whether `who` is responsible for the task `t`, by name or through a team. */
export const isResponsible = (db: Db, who: Fragment) => db`(
  exists (select 1 from public.admin_task_people tp where tp.task_id = t.id and tp.profile_id = ${who})
  or t.teams && ${teamsOf(db, who)}
)`;

/** Whether the comment `c` tags `who`, by name or through a team. Nobody's own comment tags them. */
export const isTagged = (db: Db, who: Fragment) => db`(
  exists (select 1 from public.admin_task_comment_tags g where g.comment_id = c.id and g.profile_id = ${who})
  or c.author_id is distinct from ${who} and exists (
    select 1 from unnest(${teamsOf(db, who)}) team where c.mentions @> jsonb_build_array(jsonb_build_object('id', team))
  )
)`;
