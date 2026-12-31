import { describe, expect, test } from "vitest";

import type { Db } from "./db.server";
import { getDashboard, getWidgetOrder, saveWidgetOrder, startHomeVisit } from "./dashboard.server";
import { connectTestDb } from "./test-db";
import { markUpdatesSeen } from "./updates.server";

const { inRolledBackTransaction } = connectTestDb();

async function member(tx: Db, first: string) {
  const [user] = await tx<{ id: string }[]>`
    insert into auth.users (id, email, aud, role)
    values (gen_random_uuid(), ${`u-${crypto.randomUUID()}@example.org`}, 'authenticated', 'authenticated')
    returning id
  `;
  await tx`update public.profiles set first_name = ${first} where id = ${user!.id}`;
  await tx`
    insert into public.tickets (profile_id, edition_id, status)
    select ${user!.id}, id, 'paid' from public.editions order by year desc limit 1
  `;
  return user!.id;
}

const editionId = async (tx: Db) => (await tx<{ id: number }[]>`select id from public.editions order by year desc limit 1`)[0]!.id;

describe("the dashboard", () => {
  test("counts a visit as over after an hour away", async () => {
    await inRolledBackTransaction(async (tx) => {
      const ada = await member(tx, "Ada");
      expect(await startHomeVisit(tx, ada)).toBeNull();
      // Moving around within a visit keeps it the first.
      expect(await startHomeVisit(tx, ada)).toBeNull();
      await tx`update public.profiles set home_seen_at = now() - interval '2 hours' where id = ${ada}`;
      const previous = await startHomeVisit(tx, ada);
      expect(previous).toBeInstanceOf(Date);
      expect(Date.now() - previous!.getTime()).toBeGreaterThan(3600e3);
    });
  });

  test("opening Members home leaves nothing in the archive", async () => {
    await inRolledBackTransaction(async (tx) => {
      const ada = await member(tx, "Ada");
      const archived = async () => (await tx`select 1 from public.change_log where table_name = 'profiles' and row_id = ${ada}`).length;
      const before = await archived();
      await startHomeVisit(tx, ada);
      await tx`update public.profiles set home_seen_at = now() - interval '2 hours' where id = ${ada}`;
      await startHomeVisit(tx, ada);
      expect(await archived()).toBe(before);
      await tx`update public.profiles set first_name = 'Adele' where id = ${ada}`;
      expect(await archived()).toBe(before + 1);
    });
  });

  test("saves the member's widgets, hiding the ones left out", async () => {
    await inRolledBackTransaction(async (tx) => {
      const ada = await member(tx, "Ada");
      expect(await getWidgetOrder(tx, ada)).toHaveLength(5);
      await saveWidgetOrder(tx, ada, ["shape", "nonsense", "now"]);
      expect(await getWidgetOrder(tx, ada)).toEqual(["shape", "now"]);
    });
  });

  test("counts new posts and lists new members from others, not the member's own", async () => {
    await inRolledBackTransaction(async (tx) => {
      const ada = await member(tx, "Ada");
      const grace = await member(tx, "Grace");
      await tx`insert into public.community_posts (author_id, body) values (${grace}, 'Hello all'), (${ada}, 'Mine')`;
      const before = (await getDashboard(tx, grace, await editionId(tx), null)).counts.posts;
      const dashboard = await getDashboard(tx, ada, await editionId(tx), null);
      expect(before).toBeGreaterThan(0);
      await tx`insert into public.community_posts (author_id, body) values (${ada}, 'Mine too')`;
      expect((await getDashboard(tx, ada, await editionId(tx), null)).counts.posts).toBe(dashboard.counts.posts);
      expect((await getDashboard(tx, grace, await editionId(tx), null)).counts.posts).toBe(before + 1);
      expect(dashboard.joined.items.map((p) => p.id)).toContain(grace);
      expect(dashboard.joined.items.map((p) => p.id)).not.toContain(ada);
    });
  });

  test("lists others' announcements until the member opens that page, whatever visits come between", async () => {
    await inRolledBackTransaction(async (tx) => {
      const [ada, grace] = [await member(tx, "Ada"), await member(tx, "Grace")];
      await markUpdatesSeen(tx, ada);
      const announcements = async () => (await getDashboard(tx, ada, await editionId(tx), new Date())).announcements;
      expect(await announcements()).toEqual({ items: [], total: 0 });

      // now() is fixed within a transaction, so posts are dated after that visit by hand.
      const post = (by: string, title: string, minutes: number) => tx`
        insert into public.update_posts (author_id, title, body, created_at)
        values (${by}, ${title}, '{"type":"doc","content":[]}', now() + make_interval(mins => ${minutes}))
      `;
      await post(ada, "Mine", 1);
      for (const n of [1, 2, 3, 4]) await post(grace, `News ${n}`, n);
      // The dashboard's last visit is later than every post.
      await tx`update public.profiles set home_seen_at = now() + interval '1 hour', previous_visit_at = now() + interval '1 hour' where id = ${ada}`;
      const { items, total } = await announcements();
      expect(items.map((item) => item.text)).toEqual(["News 4", "News 3", "News 2"]);
      expect(total).toBe(4);

      await tx`update public.update_last_seen set seen_at = now() + interval '1 hour' where profile_id = ${ada}`;
      expect(await announcements()).toEqual({ items: [], total: 0 });
    });
  });
});
