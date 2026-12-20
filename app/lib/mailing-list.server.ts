import type { Db } from "./db.server";
import type { ContactSource } from "./mailing-list";

export type ContactRow = { id: number; email: string; name: string | null; source: ContactSource; createdAt: Date };

/**
 * Adds an address to the mailing list. One already on it stays as it was, except that a name
 * fills in a missing one, so signing up twice changes nothing and nobody learns who is on the list.
 * Answers whether the address is new.
 */
export async function addContact(db: Db, contact: { email: string; name: string | null }, source: ContactSource): Promise<boolean> {
  const [row] = await db<{ inserted: boolean }[]>`
    insert into public.contacts (email, name, source)
    values (${contact.email}, ${contact.name}, ${source})
    on conflict (email) do update set name = excluded.name
      where public.contacts.name is null and excluded.name is not null
    returning (xmax = 0) as inserted
  `;
  return row?.inserted ?? false;
}

/** The list, newest first; `search` matches part of an address or name. */
export async function listContacts(db: Db, search = ""): Promise<ContactRow[]> {
  const like = `%${search.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
  return db<ContactRow[]>`
    select id::int as id, email, name, source, created_at as "createdAt"
    from public.contacts
    where ${search ? db`email ilike ${like} or name ilike ${like}` : db`true`}
    order by created_at desc, id desc
  `;
}

export async function countContacts(db: Db): Promise<number> {
  const [row] = await db<{ count: number }[]>`select count(*)::int as count from public.contacts`;
  return row!.count;
}

/** Takes an address off the list. The Archive keeps it, so it can be put back. */
export async function removeContact(db: Db, id: number): Promise<boolean> {
  const rows = await db`delete from public.contacts where id = ${id} returning id`;
  return rows.length > 0;
}
