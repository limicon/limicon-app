import { describe, expect, test } from "vitest";

import { listArchive, readArchiveFilters, restoreDeleted } from "./change-log.server";
import { asActor, type Db } from "./db.server";
import { connectTestDb } from "./test-db";

// Runs against the local Supabase database from `npm run db:start`.
const { sql, inRolledBackTransaction } = connectTestDb();

async function person(tx: Db, first: string) {
  const [user] = await tx<{ id: string }[]>`
    insert into auth.users (id, email, aud, role, raw_user_meta_data)
    values (gen_random_uuid(), ${`${first.toLowerCase()}-${crypto.randomUUID().slice(0, 6)}@example.org`}, 'authenticated', 'authenticated',
            ${tx.json({ given_name: first })})
    returning id
  `;
  return user!.id;
}

describe("the archive", () => {
  test("logs who changed what, and puts a deleted session back with its hosts", async () => {
    await inRolledBackTransaction(async (tx) => {
      const ada = await person(tx, "Ada");
      await tx`select set_config('app.actor', ${ada}, true)`;
      const [edition] = await tx<{ id: string }[]>`insert into public.editions (year) values (2099) returning id`;
      const [session] = await tx<{ id: string }[]>`
        insert into public.sessions (edition_id, title, time_zone) values (${edition!.id}, 'Soil and stories', 'America/Toronto') returning id
      `;
      await tx`insert into public.session_hosts (session_id, profile_id, role) values (${session!.id}, ${ada}, 'host')`;
      await tx`update public.sessions set title = 'Soil, seeds and stories' where id = ${session!.id}`;
      await tx`delete from public.sessions where id = ${session!.id}`;

      const { entries } = await listArchive(tx, readArchiveFilters(new URLSearchParams({ kind: "sessions", actor: ada })));
      const lines = entries.flatMap((e) => e.lines);
      expect(entries[0]!.actor).toBe("Ada");
      const deleted = lines.find((l) => l.action === "delete")!;
      expect(deleted).toMatchObject({ what: "Deleted session", label: "Soil, seeds and stories", alongWith: "1 session host", restorable: true });
      expect(lines.find((l) => l.action === "update")!.changes).toEqual([{ field: "title", from: "Soil and stories", to: "Soil, seeds and stories" }]);

      expect(await restoreDeleted(tx, deleted.id, ada)).toBe(2);
      expect(await tx`select title from public.sessions where id = ${session!.id}`).toEqual([{ title: "Soil, seeds and stories" }]);
      expect(await tx`select role from public.session_hosts where session_id = ${session!.id}`).toEqual([{ role: "host" }]);
      expect(await restoreDeleted(tx, deleted.id, ada)).toBe(0);
    });
  });
});

describe("asActor", () => {
  test("tags a form post's changes with who sent it, and rolls back on a server error", async () => {
    let seen: unknown;
    let actor: unknown;
    const someone = { id: crypto.randomUUID() };
    const response = await asActor(sql as unknown as Db, someone.id, async (tx) => {
      [actor] = await tx`select current_setting('app.actor') as id`;
      // The sender's account, made inside the post so the rollback removes it too.
      await tx`insert into auth.users (id, email, aud, role) values (${someone.id}, ${`actor-${someone.id}@example.org`}, 'authenticated', 'authenticated')`;
      // Code that opens its own transaction gets a savepoint inside the form post's.
      await tx.begin(async (inner) => {
        await inner`insert into public.faq_entries (question, answer) values ('Rolled back?', 'Yes')`;
      });
      [seen] = await tx`select actor_id from public.change_log where table_name = 'faq_entries' order by id desc limit 1`;
      return new Response("Something broke", { status: 500 });
    });
    expect(response.status).toBe(500);
    expect(actor).toEqual({ id: someone.id });
    expect(seen).toEqual({ actor_id: someone.id });
    expect(await sql`select 1 from public.faq_entries where question = 'Rolled back?'`).toHaveLength(0);
    expect(await sql`select 1 from auth.users where id = ${someone.id}`).toHaveLength(0);
  });
});
