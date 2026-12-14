/**
 * The site's theme in the database. Saving checks nothing about who is saving: callers check the
 * viewer has the `website` privilege first.
 */
import type { Db } from "~/lib/db.server";
import { cleanTheme, DEFAULT_THEME, type SiteTheme } from "~/lib/site-theme";

export async function getTheme(sql: Db): Promise<SiteTheme> {
  const [row] = await sql<{ theme: unknown }[]>`select theme from public.site_theme where id`;
  return row ? cleanTheme(row.theme) : DEFAULT_THEME;
}

export async function saveTheme(sql: Db, theme: SiteTheme, by: string) {
  await sql`
    insert into public.site_theme (id, theme, updated_by) values (true, ${sql.json(theme as never)}, ${by})
    on conflict (id) do update set theme = excluded.theme, updated_by = excluded.updated_by, updated_at = now()
  `;
}
