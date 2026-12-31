/**
 * Taking removed photos and files offline. Uploads at the top of the media bucket open for anyone
 * with their address (app/routes/media.ts), so once nothing on the site uses one it moves under
 * `removed/`, where only admins can open it, for the Archive and reports. Nothing is erased, and one
 * that's used again, such as by restoring a deleted page, moves back.
 */
import type { Db } from "~/lib/db.server";
import { MEDIA_KEY } from "~/lib/media";

export const REMOVED = "removed/";

/** Tables that only keep a record of what was, or never name a file. Every other table counts as using what it names. */
const RECORDS = ["change_log", "community_comment_versions", "community_reports", "update_comment_edits", "analytics_events", "analytics_totals"];

/** How long an upload may wait for its form to be saved. */
const UNSAVED_MS = 24 * 60 * 60 * 1000;

/** The most files one run moves; the next takes the rest. */
const MOST = 200;

const NAMES = "([0-9a-f-]{36}\\.[a-z0-9]{2,5})";

/** The files any row on the site names, in whatever column or rich text, so a new table needs nothing here. */
async function keysInUse(sql: Db): Promise<Set<string>> {
  const tables = await sql<{ name: string }[]>`
    select quote_ident(tablename) as name from pg_tables where schemaname = 'public' and tablename <> all(${RECORDS})
  `;
  const every = tables.map(({ name }) => `select (regexp_matches(t::text, '${NAMES}', 'g'))[1] as key from public.${name} t`).join(" union ");
  return new Set((await sql.unsafe<{ key: string }[]>(every)).map((row) => row.key));
}

async function list(media: R2Bucket, prefix: string): Promise<{ key: string; uploaded: Date }[]> {
  const found: { key: string; uploaded: Date }[] = [];
  let cursor: string | undefined;
  do {
    // The delimiter leaves out the folders, whose files have rules of their own.
    const page = await media.list({ prefix, delimiter: "/", cursor });
    found.push(...page.objects.filter(({ key }) => MEDIA_KEY.test(key.slice(prefix.length))));
    cursor = page.truncated ? page.cursor : undefined;
  } while (cursor);
  return found;
}

async function move(media: R2Bucket, from: string, to: string): Promise<void> {
  const object = await media.get(from);
  if (!object) return;
  await media.put(to, object.body, { httpMetadata: object.httpMetadata, customMetadata: object.customMetadata });
  await media.delete(from);
}

/** Moves files nothing uses out of the public's reach, and any in use again back. */
export async function hideRemovedMedia(sql: Db, media: R2Bucket): Promise<void> {
  // Listed first, so a file saved meanwhile counts as in use.
  const [open, removed] = [await list(media, ""), await list(media, REMOVED)];
  const used = await keysInUse(sql);
  // A new upload may be waiting for its form to be saved, unless it was saved and then removed.
  const saved = new Set((await sql<{ key: string }[]>`
    select distinct (regexp_matches(old_row::text, ${NAMES}, 'g'))[1] as key from public.change_log where at > now() - interval '25 hours'
  `).map((row) => row.key));
  const hide = open.filter(({ key, uploaded }) => !used.has(key) && (saved.has(key) || Date.now() - uploaded.getTime() > UNSAVED_MS));
  const show = removed.map(({ key }) => key.slice(REMOVED.length)).filter((key) => used.has(key));
  for (const key of show.slice(0, MOST)) await move(media, REMOVED + key, key);
  for (const { key } of hide.slice(0, MOST)) await move(media, key, REMOVED + key);
}
