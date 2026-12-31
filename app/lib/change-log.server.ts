/**
 * The console's Archive page: the change log (`change_log`, filled by database triggers) read as
 * one entry per form post, with who made it, when, what changed, and deleted items to restore.
 * What members write is there too, as a record to read: their edits and deletes of posts, comments
 * and form answers, in full. Admins only; callers check.
 */
import { mayChangeTeams } from "~/lib/admin-roles.server";
import type { Db } from "~/lib/db.server";
import { findAutomation } from "~/lib/automations";
import { FORMS, isFormId } from "~/lib/form-wording";
import { cleanRichText, type RichDoc } from "~/lib/rich-text";
import { isUuid } from "~/lib/uuid";

type Row = Record<string, unknown>;

/** What each logged table holds, as the page names it, and how to name one of its rows. */
const KINDS: Record<string, { one: string; many: string; label: (row: Row, people: Map<string, string>) => string | null }> = {
  editions: { one: "event settings", many: "event settings", label: (r) => text(r.name) ?? `Limicon ${r.year}` },
  ticket_tiers: { one: "ticket tier", many: "ticket tiers", label: (r) => text(r.name) },
  discount_codes: { one: "coupon code", many: "coupon codes", label: (r) => text(r.code) },
  orders: { one: "order", many: "orders", label: (r, p) => joined(text(r.status), person(r.buyer_id, p)) },
  tickets: { one: "ticket", many: "tickets", label: (r, p) => joined(text(r.status), person(r.profile_id, p)) },
  comp_invitations: { one: "comp ticket waiting for a sign-in", many: "comp tickets waiting for a sign-in", label: (r) => text(r.email) },
  registration_fields: { one: "registration form field", many: "registration form fields", label: (r) => text(r.label) },
  member_forms: { one: "members' form", many: "members' forms", label: (r) => (isFormId(r.id) ? FORMS[r.id].title : r.id === "registration" ? "Registration wording" : null) },
  site_documents: { one: "policy", many: "policies", label: (r) => text(r.title) },
  site_pages: { one: "website page", many: "website pages", label: (r) => text(r.title) },
  site_theme: { one: "site theme", many: "site theme changes", label: () => "Site theme" },
  faq_entries: { one: "FAQ entry", many: "FAQ entries", label: (r) => text(r.question) },
  contacts: { one: "mailing list address", many: "mailing list addresses", label: (r) => text(r.email) },
  edition_links: { one: "member link", many: "member links", label: (r) => text(r.label) },
  admin_roles: { one: "role", many: "roles", label: (r) => text(r.name) },
  admin_permissions: { one: "role holder", many: "role holders", label: (r, p) => joined(text(r.permission), person(r.profile_id, p)) },
  admin_invitations: { one: "role invitation", many: "role invitations", label: (r) => joined(text(r.permission), text(r.email)) },
  admin_user_notes: { one: "note", many: "notes", label: (r, p) => person(r.profile_id, p) && `about ${person(r.profile_id, p)}` },
  sessions: { one: "session", many: "sessions", label: (r) => text(r.title) },
  session_hosts: { one: "session host", many: "session hosts", label: (r, p) => person(r.profile_id, p) },
  update_posts: { one: "Announcements post", many: "Announcements posts", label: (r) => text(r.title) },
  update_templates: { one: "Announcements template", many: "Announcements templates", label: (r) => text(r.name) },
  campaign_templates: { one: "email campaign template", many: "email campaign templates", label: (r) => text(r.name) },
  email_automation_texts: { one: "automated email's wording", many: "automated emails' wording", label: (r) => (typeof r.id === "string" ? (findAutomation(r.id)?.name ?? r.id) : null) },
  community_reports: { one: "Code of Conduct report", many: "Code of Conduct reports", label: (r) => text(r.subject_name) && `about ${text(r.subject_name)}` },
  incident_reports: { one: "incident report", many: "incident reports", label: (r) => text(r.reporter_name) && `from ${text(r.reporter_name)}` },
  profiles: { one: "account", many: "accounts", label: (r, p) => person(r.id, p) },
  session_rsvps: { one: "RSVP", many: "RSVPs", label: (r, p) => person(r.profile_id, p) },
  session_attendance: { one: "attendance mark", many: "attendance marks", label: (r, p) => person(r.profile_id, p) },
  community_posts: { one: "Community post", many: "Community posts", label: (r, p) => person(r.author_id, p) },
  community_comments: { one: "Community comment", many: "Community comments", label: (r, p) => person(r.author_id, p) },
  community_post_likes: {
    one: "Community post reaction",
    many: "Community post reactions",
    label: (r, p) => joined(text(r.reaction), person(r.profile_id, p)),
  },
  community_comment_likes: {
    one: "Community comment reaction",
    many: "Community comment reactions",
    label: (r, p) => joined(text(r.reaction), person(r.profile_id, p)),
  },
  update_comments: { one: "Announcements comment", many: "Announcements comments", label: (r, p) => person(r.author_id, p) },
  update_post_likes: {
    one: "Announcements post reaction",
    many: "Announcements post reactions",
    label: (r, p) => joined(text(r.reaction), person(r.profile_id, p)),
  },
  update_comment_likes: {
    one: "Announcements comment reaction",
    many: "Announcements comment reactions",
    label: (r, p) => joined(text(r.reaction), person(r.profile_id, p)),
  },
  host_feedback: { one: "host feedback form", many: "host feedback forms", label: (r, p) => person(r.profile_id, p) },
  session_harvests: { one: "session participant feedback", many: "session participant feedback forms", label: (r, p) => person(r.profile_id, p) },
  session_content: { one: "session content form", many: "session content forms", label: (r, p) => person(r.profile_id, p) },
  stitchfest_events: { one: "Stitchfest details", many: "Stitchfest details", label: () => "Stitchfest" },
  stitchfest_applications: {
    one: "Stitchfest application",
    many: "Stitchfest applications",
    label: (r, p) => joined(text(r.title), person(r.profile_id, p)),
  },
  registration_answers: {
    one: "registration answer",
    many: "registration answers",
    label: (r, p) => joined(person(r.profile_id, p), text(r.question)?.replaceAll("_", " ") ?? null),
  },
  profile_links: { one: "profile link", many: "profile links", label: (r) => joined(text(r.platform), text(r.value)) },
  profile_keywords: { one: "profile keyword", many: "profile keywords", label: (r) => joined(text(r.kind), text(r.keyword)) },
  profile_projects: { one: "profile project", many: "profile projects", label: (r) => joined(text(r.keywords), text(r.description)) },
};

/**
 * Tables whose rows go with another's: when one is deleted along with its item, such as a
 * session's RSVPs, the page counts it there. Deleted or changed on its own, it's its own line.
 */
const DEPENDENT = new Set([
  "session_rsvps", "host_feedback", "session_harvests", "session_content", "registration_answers", "update_post_likes", "update_comment_likes", "community_post_likes",
  "community_comment_likes", "session_hosts", "session_attendance", "stitchfest_events", "stitchfest_applications",
]);

/** Frequent, small changes, shown only when the page is filtered to them. */
const QUIET = new Set(["session_rsvps", "session_attendance", "update_post_likes", "update_comment_likes", "community_post_likes", "community_comment_likes"]);

/** Tables a save replaces wholesale, so their deletes aren't items to restore one by one. */
const REPLACED = new Set(["registration_fields", "edition_links"]);

/** A profile's lists, which a save replaces when they change: shown as one change, before and after. */
const LISTS = new Set(["profile_links", "profile_keywords", "profile_projects"]);

/**
 * What members write. A delete shows the writing in full and can't be restored, so nobody's
 * deleted words go back in front of members; they come back only with a restored Announcements post or
 * session they were deleted with.
 */
const WRITING = new Set([
  "community_posts", "community_comments", "update_comments", "host_feedback", "session_harvests", "registration_answers",
  "stitchfest_applications",
]);

const RESTORABLE = Object.keys(KINDS).filter((t) => !DEPENDENT.has(t) && !REPLACED.has(t) && !LISTS.has(t) && !WRITING.has(t));

/** The item a row belongs to, and the column that names it. */
const PARENTS: Record<string, { table: string; key: string; column: string }> = {
  community_comments: { table: "community_posts", key: "post_id", column: "body" },
  community_post_likes: { table: "community_posts", key: "post_id", column: "body" },
  community_comment_likes: { table: "community_comments", key: "comment_id", column: "body" },
  update_comments: { table: "update_posts", key: "post_id", column: "title" },
  update_post_likes: { table: "update_posts", key: "post_id", column: "title" },
  update_comment_likes: { table: "update_comments", key: "comment_id", column: "body" },
  session_hosts: { table: "sessions", key: "session_id", column: "title" },
  session_rsvps: { table: "sessions", key: "session_id", column: "title" },
  session_attendance: { table: "sessions", key: "session_id", column: "title" },
  host_feedback: { table: "sessions", key: "session_id", column: "title" },
  session_harvests: { table: "sessions", key: "session_id", column: "title" },
};

/** Filter choices for the kind of item, in menu order. */
export const ARCHIVE_KINDS = Object.entries(KINDS)
  .map(([table, kind]) => ({ value: table, label: kind.many[0]!.toUpperCase() + kind.many.slice(1) }));

/**
 * Fields whose values the Archive leaves out of an update. A recording may be for its session's
 * participants only, which admins aren't an exception to.
 */
const WITHHELD = new Set(["session_content.recording_link", "session_content.recording_files"]);

const NOISY = new Set(["updated_at", "updated_by", "decided_at", "decided_by", "edited_at", "mentions", "body_doc", "schedule_layout", "time_zone"]);

/** Columns that say which row it is or when it was written, shown apart from the writing itself. */
const NOT_WRITING = new Set([
  "id", "post_id", "parent_id", "session_id", "edition_id", "author_id", "profile_id", "image_key", "voice_note_key", "created_at", "submitted_at", "answered_at",
]);

function text(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

function person(id: unknown, people: Map<string, string>) {
  return typeof id === "string" ? (people.get(id) ?? null) : null;
}

function joined(...parts: (string | null)[]) {
  return parts.filter(Boolean).join(", ") || null;
}

/** A value in words, cut short unless `full`. */
function show(value: unknown, full: boolean): string {
  if (value === null || value === undefined || value === "") return "(empty)";
  if (Array.isArray(value) && value.every((v) => typeof v === "string")) return value.join(", ") || "(empty)";
  if (typeof value === "boolean") return value ? "yes" : "no";
  const shown = typeof value === "string" ? value : typeof value === "object" ? "(formatted text)" : String(value);
  return !full && shown.length > 80 ? `${shown.slice(0, 77)}…` : shown;
}

const when = (value: unknown) => (typeof value === "string" ? new Date(value) : null);

const fieldName = (key: string) => key.replace(/_id$/, "").replaceAll("_", " ");

/** Something a member wrote and that was then deleted, as it stood, with what it said before. */
export type ArchiveRecord = {
  id: number;
  by: string | null;
  /** The post or session it was on. */
  on: string | null;
  writtenAt: Date | null;
  text: string;
  imageKey: string | null;
  voiceKey: string | null;
  /** Newest first. `until` is when the next version replaced it, when that's what was kept. */
  earlier: { text: string; imageKey?: string | null; writtenAt: Date | null; until: Date | null }[];
};

export type ArchiveLine = {
  id: number;
  action: "insert" | "update" | "delete";
  /** "Deleted session", "Updated 3 registration form fields". */
  what: string;
  label: string | null;
  /** The post or session a single row belongs to. */
  on: string | null;
  /** Deleted writing, in full. */
  records: ArchiveRecord[];
  /** For one updated row: each changed field, before and after, in full for what members write. */
  changes: { field: string; from: string; to: string }[];
  /** For an updated template: the version the update replaced, to look at or bring back. */
  earlierVersion: { title: string; body: RichDoc } | null;
  /** Rows deleted along with this one, such as a session's RSVPs. */
  alongWith: string | null;
  /** A deleted item that can be put back, and whether it has been. */
  restorable: boolean;
  restoredAt: Date | null;
  restoredBy: string | null;
};

/** A template as a logged row has it. */
function templateVersion(row: Row | null): ArchiveLine["earlierVersion"] {
  const body = cleanRichText(row?.body);
  return body && { title: text(row?.title) ?? "", body };
}

export type ArchiveEntry = { txid: string; at: Date; actor: string | null; lines: ArchiveLine[] };

export type ArchiveFilters = { show: "all" | "deleted"; kind: string | null; actor: string | null; page: number };

export function readArchiveFilters(query: URLSearchParams): ArchiveFilters {
  const page = Number(query.get("page"));
  const kind = query.get("kind");
  const actor = query.get("actor");
  return {
    show: query.get("show") === "deleted" ? "deleted" : "all",
    kind: kind && Object.hasOwn(KINDS, kind) ? kind : null,
    actor: isUuid(actor) ? actor : null,
    page: Number.isInteger(page) && page > 0 ? page : 1,
  };
}

export const ARCHIVE_PER_PAGE = 30;

type LogRow = {
  id: string;
  at: Date;
  actorId: string | null;
  actor: string | null;
  tableName: string;
  action: "insert" | "update" | "delete";
  oldRow: Row | null;
  newRow: Row | null;
  txid: string;
  restoredAt: Date | null;
  restoredBy: string | null;
};

const verb = { insert: "Added", update: "Updated", delete: "Deleted" } as const;

/**
 * A page of the archive as `viewer`, an admin, may see it, newest first, with whether there's
 * another page. A private incident report is left out for everyone it's hidden from.
 */
export async function listArchive(sql: Db, f: ArchiveFilters, viewer: string): Promise<{ entries: ArchiveEntry[]; more: boolean }> {
  const shown = f.kind ? [f.kind] : Object.keys(KINDS).filter((t) => !QUIET.has(t));
  const deletable = shown.filter((t) => !REPLACED.has(t));
  const visible = sql`not (table_name = 'incident_reports' and coalesce(new_row, old_row)->'hidden_from' @> jsonb_build_array(${viewer}::text))
    and not (table_name = 'community_reports' and coalesce(new_row->>'subject_id', old_row->>'subject_id', '') = ${viewer}::text)`;
  const txids = await sql<{ txid: string }[]>`
    select txid from public.change_log
    where table_name = any(${shown})
      ${f.show === "deleted" ? sql`and action = 'delete' and table_name = any(${deletable})` : sql``}
      ${f.actor ? sql`and actor_id = ${f.actor}` : sql``}
      and ${visible}
    group by txid
    order by max(at) desc, txid desc
    limit ${ARCHIVE_PER_PAGE + 1} offset ${(f.page - 1) * ARCHIVE_PER_PAGE}
  `;
  const more = txids.length > ARCHIVE_PER_PAGE;
  const ids = txids.slice(0, ARCHIVE_PER_PAGE).map((t) => t.txid);
  if (!ids.length) return { entries: [], more: false };

  const name = (alias: string, users: string) =>
    sql.unsafe(`coalesce(nullif(trim(concat_ws(' ', ${alias}.first_name, ${alias}.last_name)), ''), ${users}.email)`);
  const rows = await sql<LogRow[]>`
    select c.id, c.at, c.actor_id as "actorId", ${name("a", "au")} as actor, c.table_name as "tableName", c.action,
           c.old_row as "oldRow", c.new_row as "newRow", c.txid, c.restored_at as "restoredAt", ${name("r", "ru")} as "restoredBy"
    from public.change_log c
    left join public.profiles a on a.id = c.actor_id left join auth.users au on au.id = a.id
    left join public.profiles r on r.id = c.restored_by left join auth.users ru on ru.id = r.id
    where c.txid = any(${ids}::bigint[]) and ${visible}
    order by c.id
  `;

  // Names for the people rows refer to, including ones whose accounts are gone.
  const personIds = new Set<string>();
  for (const row of rows) {
    for (const data of [row.oldRow, row.newRow]) {
      for (const key of ["profile_id", "buyer_id", "author_id"]) if (typeof data?.[key] === "string") personIds.add(data[key] as string);
      if (row.tableName === "profiles" && typeof data?.id === "string") personIds.add(data.id);
    }
  }
  const people = new Map<string, string>();
  if (personIds.size) {
    const found = await sql<{ id: string; name: string }[]>`
      select p.id, ${name("p", "u")} as name from public.profiles p left join auth.users u on u.id = p.id
      where p.id = any(${[...personIds]}::uuid[])
    `;
    for (const p of found) people.set(p.id, p.name);
  }
  const gone = [...personIds].filter((id) => !people.has(id));
  if (gone.length) {
    const found = await sql<{ id: string; name: string }[]>`
      select distinct on (row_id) row_id as id,
             coalesce(nullif(trim(concat_ws(' ', old_row ->> 'first_name', old_row ->> 'last_name')), ''), 'A removed account') as name
      from public.change_log
      where table_name = 'profiles' and action = 'delete' and row_id = any(${gone})
      order by row_id, id desc
    `;
    for (const p of found) people.set(p.id, p.name);
  }

  // The posts and sessions rows belong to, from the live tables or, once deleted, the log.
  const wanted = new Map<string, { column: string; ids: Set<string> }>();
  for (const row of rows) {
    const parent = PARENTS[row.tableName];
    const id = parent && (row.oldRow ?? row.newRow)?.[parent.key];
    if (!parent || typeof id !== "string") continue;
    if (!wanted.has(parent.table)) wanted.set(parent.table, { column: parent.column, ids: new Set() });
    wanted.get(parent.table)!.ids.add(id);
  }
  const parents = new Map<string, string>();
  for (const [table, { column, ids: parentIds }] of wanted) {
    const list = [...parentIds];
    const found = await sql<{ id: string; name: string }[]>`
      (select distinct on (row_id) row_id as id, old_row ->> ${column}::text as name
       from public.change_log where table_name = ${table} and action = 'delete' and row_id = any(${list})
       order by row_id, id desc)
      union all
      select id::text, ${sql(column)} from ${sql(`public.${table}`)} where id = any(${list}::uuid[])
    `;
    for (const p of found) parents.set(p.id, p.name);
  }
  const on = (table: string, row: Row) => {
    const parent = PARENTS[table];
    const name = parent && parents.get(String(row[parent.key]));
    return name ? show(name, false) : null;
  };

  // A deleted Community post's earlier text is in its logged edits. Comments keep their own.
  const deletedPosts = rows.filter((r) => r.tableName === "community_posts" && r.action === "delete").map((r) => String(r.oldRow?.id));
  const postEdits = deletedPosts.length
    ? await sql<{ id: string; text: string; writtenAt: string; until: Date }[]>`
        select row_id as id, old_row ->> 'body' as text,
               coalesce(old_row ->> 'edited_at', old_row ->> 'created_at') as "writtenAt", at as until
        from public.change_log
        where table_name = 'community_posts' and action = 'update' and row_id = any(${deletedPosts})
        order by change_log.id desc
      `
    : [];

  const toRecord = (row: LogRow, inTx: LogRow[]): ArchiveRecord => {
    const r = row.oldRow ?? {};
    const edits = inTx.filter((e) => e.action === "delete" && e.oldRow?.comment_id === r.id);
    const earlier = [
      ...postEdits.filter((e) => e.id === r.id).map((e) => ({ text: e.text, writtenAt: when(e.writtenAt), until: e.until })),
      ...edits
        .filter((e) => e.tableName === "community_comment_versions")
        .map((e) => ({ text: String(e.oldRow?.body), imageKey: text(e.oldRow?.image_key), writtenAt: when(e.oldRow?.written_at), until: null })),
      ...edits
        .filter((e) => e.tableName === "update_comment_edits")
        .map((e) => ({ text: String(e.oldRow?.previous_body), imageKey: text(e.oldRow?.previous_image_key), writtenAt: null, until: when(e.oldRow?.edited_at) })),
    ].sort((x, y) => Number(y.until ?? y.writtenAt) - Number(x.until ?? x.writtenAt));
    const answers = Object.entries(r)
      .filter(([k, v]) => !NOT_WRITING.has(k) && !NOISY.has(k) && v !== null && !(Array.isArray(v) && v.length === 0))
      .map(([k, v]) => `${fieldName(k)}: ${show(v, true)}`);
    return {
      id: Number(row.id),
      by: person(r.author_id ?? r.profile_id, people),
      on: on(row.tableName, r),
      writtenAt: when(r.edited_at ?? r.updated_at ?? r.submitted_at ?? r.answered_at ?? r.created_at),
      // A comment that's only a picture has a body, with nothing in it.
      text: typeof r.body === "string" ? r.body.trim() : answers.join("\n"),
      imageKey: text(r.image_key),
      voiceKey: text(r.voice_note_key),
      earlier,
    };
  };

  const entries = ids.map((txid) => {
    const inTx = rows.filter((r) => r.txid === txid);
    const lines: ArchiveLine[] = [];
    const groups = new Map<string, LogRow[]>();
    for (const row of inTx) {
      // Each edit of someone's writing is its own line, so every answer changed at once shows.
      const own = WRITING.has(row.tableName) && row.action === "update" ? `:${row.id}` : "";
      const key = `${row.tableName}:${row.action}${own}`;
      groups.set(key, [...(groups.get(key) ?? []), row]);
    }
    const dependents = inTx.filter((r) => DEPENDENT.has(r.tableName) && r.action === "delete");
    const deletesMain = inTx.some((r) => r.action === "delete" && r.tableName in KINDS && !DEPENDENT.has(r.tableName) && !LISTS.has(r.tableName));
    const shownDependents = new Set<string>();
    for (const group of groups.values()) {
      const first = group[0]!;
      const { tableName: table, action } = first;
      const kind = KINDS[table];
      if (!kind || (QUIET.has(table) && f.kind !== table)) continue;
      if (DEPENDENT.has(table) && action === "delete" && deletesMain && f.kind !== table) continue;
      const data = (action === "delete" ? first.oldRow : first.newRow) ?? {};
      const line = { id: Number(first.id), alongWith: null, earlierVersion: null, records: [], restorable: false, restoredAt: null, restoredBy: null };

      if (LISTS.has(table)) {
        const before = groups.get(`${table}:delete`) ?? [];
        // The list's deletes and inserts make one line, on whichever came first.
        if (action === "insert" && before.length) continue;
        const list = (logged: LogRow[]) => logged.map((r) => kind.label(r.oldRow ?? r.newRow ?? {}, people)).filter(Boolean).join("; ") || "(empty)";
        const after = groups.get(`${table}:insert`) ?? [];
        lines.push({
          ...line,
          action: after.length ? "update" : "delete",
          what: `${after.length ? "Updated" : "Deleted"} ${kind.many}`,
          label: person(data.profile_id, people),
          on: null,
          changes: [{ field: kind.many, from: list(before), to: list(after) }],
        });
        continue;
      }

      const changes =
        group.length === 1 && action === "update"
          ? Object.keys({ ...first.oldRow, ...first.newRow })
              .filter((k) => !NOISY.has(k) && JSON.stringify(first.oldRow?.[k]) !== JSON.stringify(first.newRow?.[k]))
              .map((k) => {
                const full = WRITING.has(table) || table === "profiles";
                if (WITHHELD.has(`${table}.${k}`)) return { field: fieldName(k), from: "(not shown)", to: "(not shown)" };
                return { field: fieldName(k), from: show(first.oldRow?.[k], full), to: show(first.newRow?.[k], full) };
              })
          : [];
      if (action === "update" && group.length === 1 && changes.length === 0) continue;
      let alongWith: string | null = null;
      if (action === "delete" && !DEPENDENT.has(table) && dependents.length) {
        const counts = new Map<string, number>();
        for (const d of dependents) {
          if (shownDependents.has(d.id)) continue;
          shownDependents.add(d.id);
          counts.set(d.tableName, (counts.get(d.tableName) ?? 0) + 1);
        }
        alongWith = [...counts].map(([t, n]) => `${n} ${n === 1 ? KINDS[t]!.one : KINDS[t]!.many}`).join(", ") || null;
      }
      const records = action === "delete" && WRITING.has(table) ? group.map((r) => toRecord(r, inTx)) : [];
      const named = group.length === 1 || (action === "delete" && !REPLACED.has(table));
      lines.push({
        ...line,
        action,
        what: group.length === 1 ? `${verb[action]} ${kind.one}` : `${verb[action]} ${group.length} ${kind.many}`,
        // Items deleted together are each named, and restored together. Records name their writers.
        label: named && !records.length ? joined(...group.map((r) => kind.label((action === "delete" ? r.oldRow : r.newRow) ?? {}, people))) : null,
        on: group.length === 1 && !records.length ? on(table, data) : null,
        changes,
        earlierVersion: table === "update_templates" && action === "update" && group.length === 1 ? templateVersion(first.oldRow) : null,
        alongWith,
        records,
        restorable: action === "delete" && RESTORABLE.includes(table),
        restoredAt: first.restoredAt,
        restoredBy: first.restoredBy,
      });
    }
    return { txid, at: inTx.at(-1)?.at ?? new Date(), actor: inTx.find((r) => r.actor)?.actor ?? null, lines };
  });
  return { entries: entries.filter((e) => e.lines.length), more };
}

/** Everyone who has made a logged change, for the Archive's "Who" filter. */
export async function listArchiveActors(sql: Db): Promise<{ id: string; name: string }[]> {
  return sql<{ id: string; name: string }[]>`
    select p.id, coalesce(nullif(trim(concat_ws(' ', p.first_name, p.last_name)), ''), u.email, 'Unknown') as name
    from public.profiles p left join auth.users u on u.id = p.id
    where exists (select 1 from public.change_log c where c.actor_id = p.id)
    order by 2
  `;
}

/**
 * Whether `restorer` may put back the roles and invitations deleted along with a change. The rules
 * for giving a role hold here too: a deactivated account gets none, and only the Organizing Team
 * puts someone on it.
 */
async function mayRestoreRoles(sql: Db, changeId: number, restorer: string): Promise<boolean> {
  const [row] = await sql<{ deactivated: boolean; organizing: boolean }[]>`
    select coalesce(bool_or(p.deactivated_at is not null), false) as deactivated,
           coalesce(bool_or(c.old_row -> 'teams' @> '["organizing"]'), false) as organizing
    from public.change_log c
    left join public.profiles p on c.table_name = 'admin_permissions' and p.id::text = c.old_row ->> 'profile_id'
    where c.txid = (select txid from public.change_log where id = ${changeId}) and c.action = 'delete' and c.restored_at is null
      and c.table_name in ('admin_permissions', 'admin_invitations')
  `;
  return !row!.deactivated && (!row!.organizing || (await mayChangeTeams(sql, restorer, [], ["organizing"])));
}

/**
 * Puts back a deleted item and what was deleted with it. Returns how many rows came back: none
 * for a kind that can't be restored, such as a member's post or comment, for a template while
 * another has its name, or for a role the restorer couldn't give (`mayRestoreRoles`).
 */
export async function restoreDeleted(sql: Db, changeId: number, restorer: string): Promise<number> {
  const allowed = await sql`select 1 from public.change_log where id = ${changeId} and table_name = any(${RESTORABLE})`;
  if (!allowed.length) return 0;
  // restore_deleted would skip the template but mark it restored, so it could never come back.
  const taken = await sql`
    select 1 from public.change_log c join public.update_templates t on lower(t.name) = lower(c.old_row ->> 'name')
    where c.id = ${changeId} and c.table_name = 'update_templates'
  `;
  if (taken.length) return 0;
  if (!(await mayRestoreRoles(sql, changeId, restorer))) return 0;
  const [row] = await sql<{ restored: number }[]>`select public.restore_deleted(${changeId}, ${restorer}) as restored`;
  return row!.restored;
}

/**
 * Makes a template's title and body what they were before a logged update. This is itself a
 * logged update, so the version it replaces can be brought back too. Returns how many templates
 * changed: none when the change isn't a template's update, or the template is deleted.
 */
export async function restoreTemplateVersion(sql: Db, changeId: number): Promise<number> {
  const rows = await sql`
    update public.update_templates t
    set title = c.old_row ->> 'title', body = c.old_row -> 'body', updated_at = now()
    from public.change_log c
    where c.id = ${changeId} and c.table_name = 'update_templates' and c.action = 'update' and t.id::text = c.row_id
    returning t.id
  `;
  return rows.length;
}
