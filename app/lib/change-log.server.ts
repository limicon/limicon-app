/**
 * The console's Archive page: the change log (`change_log`, filled by database triggers) read as
 * one entry per form post, with who made it, when, what changed, and deleted items to restore.
 * Admins only; callers check.
 */
import type { Db } from "~/lib/db.server";

type Row = Record<string, unknown>;

/** What each logged table holds, as the page names it, and how to name one of its rows. */
const KINDS: Record<string, { one: string; many: string; label: (row: Row, people: Map<string, string>) => string | null }> = {
  editions: { one: "event settings", many: "event settings", label: (r) => text(r.name) ?? `Limicon ${r.year}` },
  ticket_tiers: { one: "ticket tier", many: "ticket tiers", label: (r) => text(r.name) },
  orders: { one: "order", many: "orders", label: (r, p) => joined(text(r.status), person(r.buyer_id, p)) },
  tickets: { one: "ticket", many: "tickets", label: (r, p) => joined(text(r.status), person(r.profile_id, p)) },
  comp_invitations: { one: "comp ticket waiting for a sign-in", many: "comp tickets waiting for a sign-in", label: (r) => text(r.email) },
  registration_fields: { one: "registration form field", many: "registration form fields", label: (r) => text(r.label) },
  site_documents: { one: "policy", many: "policies", label: (r) => text(r.title) },
  site_pages: { one: "website page", many: "website pages", label: (r) => text(r.title) },
  faq_entries: { one: "FAQ entry", many: "FAQ entries", label: (r) => text(r.question) },
  edition_links: { one: "member link", many: "member links", label: (r) => text(r.label) },
  admin_roles: { one: "role", many: "roles", label: (r) => text(r.name) },
  admin_permissions: { one: "role holder", many: "role holders", label: (r, p) => joined(text(r.permission), person(r.profile_id, p)) },
  admin_invitations: { one: "role invitation", many: "role invitations", label: (r) => joined(text(r.permission), text(r.email)) },
  admin_user_notes: { one: "note", many: "notes", label: (r, p) => person(r.profile_id, p) && `about ${person(r.profile_id, p)}` },
  sessions: { one: "session", many: "sessions", label: (r) => text(r.title) },
  session_hosts: { one: "session host", many: "session hosts", label: (r, p) => person(r.profile_id, p) },
  update_posts: { one: "Updates post", many: "Updates posts", label: (r) => text(r.title) },
  profiles: { one: "account", many: "accounts", label: (r, p) => person(r.id, p) },
  session_rsvps: { one: "RSVP", many: "RSVPs", label: (r, p) => person(r.profile_id, p) },
  host_feedback: { one: "host feedback form", many: "host feedback forms", label: () => null },
  session_harvests: { one: "session harvest", many: "session harvests", label: () => null },
  registration_answers: { one: "registration answer", many: "registration answers", label: () => null },
  update_comments: { one: "comment", many: "comments", label: () => null },
  update_post_likes: { one: "like", many: "likes", label: () => null },
};

/**
 * Tables whose rows go with another's: their deletes are logged so a restore is complete, and
 * the page counts them under the item they went with.
 */
const DEPENDENT = new Set(["session_rsvps", "host_feedback", "session_harvests", "registration_answers", "update_comments", "update_post_likes", "session_hosts"]);

/** Tables a save replaces wholesale, so their deletes aren't items to restore one by one. */
const REPLACED = new Set(["registration_fields", "edition_links"]);

/** Filter choices for the kind of item, in menu order. */
export const ARCHIVE_KINDS = Object.entries(KINDS)
  .filter(([table]) => !DEPENDENT.has(table))
  .map(([table, kind]) => ({ value: table, label: kind.many[0]!.toUpperCase() + kind.many.slice(1) }));

const NOISY = new Set(["updated_at", "updated_by", "schedule_layout", "time_zone"]);

function text(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

function person(id: unknown, people: Map<string, string>) {
  return typeof id === "string" ? (people.get(id) ?? null) : null;
}

function joined(...parts: (string | null)[]) {
  return parts.filter(Boolean).join(", ") || null;
}

function short(value: unknown): string {
  if (value === null || value === undefined || value === "") return "(empty)";
  const shown = typeof value === "string" ? value : typeof value === "object" ? "(formatted text)" : String(value);
  return shown.length > 80 ? `${shown.slice(0, 77)}…` : shown;
}

const fieldName = (key: string) => key.replace(/_id$/, "").replaceAll("_", " ");

export type ArchiveLine = {
  id: number;
  action: "insert" | "update" | "delete";
  /** "Deleted session", "Updated 3 registration form fields". */
  what: string;
  label: string | null;
  /** For one updated row: each changed field, with short before and after values. */
  changes: { field: string; from: string; to: string }[];
  /** Rows deleted along with this one, such as a session's RSVPs. */
  alongWith: string | null;
  /** A deleted item that can be put back, and whether it has been. */
  restorable: boolean;
  restoredAt: Date | null;
  restoredBy: string | null;
};

export type ArchiveEntry = { txid: string; at: Date; actor: string | null; lines: ArchiveLine[] };

export type ArchiveFilters = { show: "all" | "deleted"; kind: string | null; actor: string | null; page: number };

export function readArchiveFilters(query: URLSearchParams): ArchiveFilters {
  const page = Number(query.get("page"));
  const kind = query.get("kind");
  const actor = query.get("actor");
  return {
    show: query.get("show") === "deleted" ? "deleted" : "all",
    kind: kind && kind in KINDS && !DEPENDENT.has(kind) ? kind : null,
    actor: actor && /^[0-9a-f-]{36}$/i.test(actor) ? actor : null,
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

/** A page of the archive, newest first, with whether there's another page. */
export async function listArchive(sql: Db, f: ArchiveFilters): Promise<{ entries: ArchiveEntry[]; more: boolean }> {
  const main = Object.keys(KINDS).filter((t) => !DEPENDENT.has(t));
  const restorable = main.filter((t) => !REPLACED.has(t));
  const txids = await sql<{ txid: string }[]>`
    select txid from public.change_log
    where table_name = any(${f.kind ? [f.kind] : main})
      ${f.show === "deleted" ? sql`and action = 'delete' and table_name = any(${restorable})` : sql``}
      ${f.actor ? sql`and actor_id = ${f.actor}` : sql``}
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
    where c.txid = any(${ids}::bigint[])
    order by c.id
  `;

  // Names for the people rows refer to, including ones whose accounts are gone.
  const personIds = new Set<string>();
  for (const row of rows) {
    for (const data of [row.oldRow, row.newRow]) {
      for (const key of ["profile_id", "buyer_id"]) if (typeof data?.[key] === "string") personIds.add(data[key] as string);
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
  for (const row of rows) {
    if (row.tableName === "profiles" && row.action === "delete" && typeof row.oldRow?.id === "string") {
      people.set(row.oldRow.id, text(row.oldRow.first_name) ?? "a removed account");
    }
  }

  const entries = ids.map((txid) => {
    const inTx = rows.filter((r) => r.txid === txid);
    const lines: ArchiveLine[] = [];
    const groups = new Map<string, LogRow[]>();
    for (const row of inTx) {
      const key = `${row.tableName}:${row.action}`;
      groups.set(key, [...(groups.get(key) ?? []), row]);
    }
    const dependents = inTx.filter((r) => DEPENDENT.has(r.tableName) && r.action === "delete");
    const deletesMain = inTx.some((r) => r.action === "delete" && !DEPENDENT.has(r.tableName));
    const shownDependents = new Set<string>();
    for (const [key, group] of groups) {
      const [table, action] = key.split(":") as [string, LogRow["action"]];
      const kind = KINDS[table];
      if (!kind) continue;
      // Dependent rows are counted under the item they went with. Only session hosts show on
      // their own, when a session's hosts change without the session being deleted.
      if (DEPENDENT.has(table) && (table !== "session_hosts" || (action === "delete" && deletesMain))) continue;
      const first = group[0]!;
      const data = (first.action === "delete" ? first.oldRow : first.newRow) ?? {};
      const changes =
        group.length === 1 && action === "update"
          ? Object.keys({ ...first.oldRow, ...first.newRow })
              .filter((k) => !NOISY.has(k) && JSON.stringify(first.oldRow?.[k]) !== JSON.stringify(first.newRow?.[k]))
              .map((k) => ({ field: fieldName(k), from: short(first.oldRow?.[k]), to: short(first.newRow?.[k]) }))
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
      lines.push({
        id: Number(first.id),
        action,
        what: group.length === 1 ? `${verb[action]} ${kind.one}` : `${verb[action]} ${group.length} ${kind.many}`,
        label: group.length === 1 ? kind.label(data, people) : null,
        changes,
        alongWith,
        restorable: action === "delete" && group.length === 1 && !REPLACED.has(table) && !DEPENDENT.has(table),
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

/** Puts back a deleted item and what was deleted with it. Returns how many rows came back. */
export async function restoreDeleted(sql: Db, changeId: number, restorer: string): Promise<number> {
  const [row] = await sql<{ restored: number }[]>`select public.restore_deleted(${changeId}, ${restorer}) as restored`;
  return row!.restored;
}
