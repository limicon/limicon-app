import { expect, test } from "vitest";

import { rollUpAnalytics } from "./analytics-totals.server";
import { getConversation, getNotificationReach, getTakingPart, getUpdatesReach } from "./insight-community.server";
import { getRecording } from "./insight-funnels.server";
import { connectTestApp, type TestApp } from "../test/app";
import type { Person } from "../test/factories";

const { inApp } = connectTestApp();

/** The Wednesday around 10 March of the test's own Limicon, since what came before an earlier one ended isn't counted. */
function wednesday(year: number) {
  const now = new Date(`${year}-03-10T17:00:00Z`);
  now.setUTCDate(now.getUTCDate() + 3 - now.getUTCDay());
  return { now, ago: (days: number, from = now) => new Date(from.getTime() - days * 86_400_000) };
}
const ALL = { from: null, to: null, team: false };

const opened = (app: TestApp, edition: number, who: Person, at: Date, page = "community") => app.db`
  insert into public.analytics_events (edition_id, profile_id, signed_in, name, route, at) values (${edition}, ${who.id}, true, 'page_viewed', ${`/members/${page}`}, ${at})
`;
async function post(app: TestApp, who: Person, at: Date) {
  const [row] = await app.db<{ id: string }[]>`insert into public.community_posts (author_id, body, created_at) values (${who.id}, 'Hello', ${at}) returning id`;
  return row!.id;
}
async function comment(app: TestApp, who: Person, postId: string, at: Date, parent: string | null = null) {
  const [row] = await app.db<{ id: string }[]>`insert into public.community_comments (post_id, author_id, body, parent_id, created_at) values (${postId}, ${who.id}, 'Hi', ${parent}, ${at}) returning id`;
  return row!.id;
}
const update = async (app: TestApp, title: string, at: Date) => (await app.db<{ id: string }[]>`insert into public.update_posts (title, body, created_at) values (${title}, '{}', ${at}) returning id`)[0]!.id;
const members = (app: TestApp, count: number) => Promise.all(Array.from({ length: count }, () => app.member()));

test("counts who reads and who takes part, each person once, the team only when asked", () => inApp(async (app) => {
  const { id, year } = await app.edition();
  const { now, ago } = wednesday(year);
  const [ada, grace, edith, hidden] = await members(app, 4) as [Person, Person, Person, Person];
  const boss = await app.admin();
  await app.ticket(boss, "comp");
  await app.db`update public.profiles set count_visits = false where id = ${hidden.id}`;
  for (const who of [ada, grace, edith, boss, hidden]) await opened(app, id, who, ago(1));
  await opened(app, id, grace, ago(9));
  const first = await post(app, ada, ago(1));
  await post(app, ada, ago(2));
  await post(app, boss, ago(1));
  await comment(app, ada, first, ago(1));
  // Edith took part a while ago, so on recent dates alone they only read.
  await app.db`insert into public.community_post_likes (post_id, profile_id, created_at) values (${first}, ${edith.id}, ${ago(20)})`;

  const recording = await getRecording(app.db, id, now);
  const part = await getTakingPart(app.db, id, ALL, recording, now);
  expect(part).toMatchObject({ members: 4, counted: 3, people: { read: 3, reacted: 1, commented: 1, posted: 1 }, readOnly: 1 });
  expect(part.weekly.read.slice(-3).map((w) => w.count)).toEqual([null, 1, 3]);
  expect(part.weekly.posted.at(-1)).toEqual({ weekOf: ago(2).toISOString().slice(0, 10), count: 1 });
  expect((await getTakingPart(app.db, id, { ...ALL, from: ago(5) }, recording, now)).readOnly).toBe(2);
  expect(await getTakingPart(app.db, id, { ...ALL, team: true }, recording, now)).toMatchObject({ members: 5, people: { read: 4, posted: 2 } });
}));

test("doesn't take unrecorded readers for nobody, nor count what came before this Limicon", () => inApp(async (app) => {
  const { id, year } = await app.edition();
  const ada = await app.member();
  await app.newEdition(year - 1);
  await post(app, ada, new Date(`${year - 1}-03-10T12:00:00Z`));
  await post(app, ada, new Date(`${year - 1}-05-01T12:00:00Z`));
  const part = await getTakingPart(app.db, id, ALL, { since: null, over: false }, new Date(`${year}-01-10T12:00:00Z`));
  expect(part).toMatchObject({ people: { read: null, posted: 1 }, readOnly: null });
  expect((await getConversation(app.db, id, ALL)).posts).toBe(1);
}));

test("says how many posts go unanswered, how soon answers come, and whether a few people write most", () => inApp(async (app) => {
  const { id, year } = await app.edition();
  const { now, ago } = wednesday(year);
  const everyone = await members(app, 10);
  const [ada, grace] = everyone as [Person, Person];
  const answered = await post(app, ada, ago(10));
  const own = await comment(app, ada, answered, ago(9.9));
  await comment(app, grace, answered, ago(9.75), own);
  // Only its author has commented, so it's unanswered.
  await comment(app, ada, await post(app, ada, ago(5)), ago(4));
  await post(app, ada, ago(1));
  expect(await getConversation(app.db, id, ALL, now)).toEqual({
    posts: 3, comments: 2, replies: 1, reactions: 0, settled: 2, unanswered: 1, hoursToAnswer: expect.closeTo(6, 1), topFive: null,
  });
  for (const who of everyone) await post(app, who, ago(3));
  // Ada's four and one each from four others, of 13.
  expect((await getConversation(app.db, id, ALL, now)).topFive).toBe(62);
}));

test("counts who opened Announcements in the week after each post, and which notifications were seen", () => inApp(async (app) => {
  const { id, year } = await app.edition();
  const { now, ago } = wednesday(year);
  const [ada, grace] = await members(app, 2) as [Person, Person];
  await app.db`delete from public.update_posts`;
  await update(app, "Before recording", ago(30));
  await opened(app, id, ada, ago(20), "updates");
  const older = await update(app, "Older", ago(12));
  await update(app, "Newer", ago(3));
  await opened(app, id, ada, ago(11), "updates");
  await opened(app, id, ada, ago(2), "updates");
  await opened(app, id, ada, ago(1), "updates");
  await opened(app, id, grace, ago(4), "updates");
  await app.db`insert into public.update_post_likes (post_id, profile_id) values (${older}, ${grace.id})`;
  const reach = await getUpdatesReach(app.db, id, ALL, await getRecording(app.db, id, now), now);
  expect(reach.map(({ title, opened, open, reactions }) => [title, opened, open, reactions])).toEqual([["Newer", 1, true, 0], ["Older", 1, false, 1], ["Before recording", null, false, 0]]);

  const about = await post(app, ada, ago(2));
  await app.db`
    insert into public.notifications (recipient_id, kind, post_id, update_post_id, created_at, seen_at) values
      (${ada.id}, 'comment', ${about}, null, ${ago(2)}, ${ago(1)}), (${grace.id}, 'mention', ${about}, null, ${ago(2)}, null), (${grace.id}, 'everyone', null, ${older}, ${ago(2)}, null)
  `;
  expect(await getNotificationReach(app.db, id, ALL)).toEqual([
    { place: "community", sent: 2, seen: 1, hoursToSee: expect.closeTo(24, 3) }, { place: "updates", sent: 1, seen: 0, hoursToSee: null },
  ]);
}));

test("keeps who only read and what each Update reached once the events are gone", () => inApp(async (app) => {
  const { id, year } = await app.edition();
  const { ago } = wednesday(year);
  const during = new Date(`${year}-03-21T15:00:00Z`);
  const [ada, grace] = await members(app, 2) as [Person, Person];
  const boss = await app.admin();
  await app.ticket(boss, "comp");
  await opened(app, id, ada, ago(1, during), "updates");
  const news = await update(app, "News", during);
  for (const who of [ada, grace, boss]) for (const page of ["community", "updates"]) await opened(app, id, who, new Date(during.getTime() + 3600_000), page);
  await post(app, ada, during);
  const next = new Date(`${year}-03-23T12:00:00Z`);
  await rollUpAnalytics(app.db, next);
  await rollUpAnalytics(app.db, next);
  const later = new Date(`${year}-08-01T12:00:00Z`);
  await rollUpAnalytics(app.db, later);
  const recording = await getRecording(app.db, id, later);
  expect(recording).toEqual({ since: null, over: true });
  const part = await getTakingPart(app.db, id, ALL, recording, later);
  expect(part).toMatchObject({ people: { read: 2, posted: 1 }, readOnly: 1 });
  expect(part.weekly.read.map((w) => w.count).filter(Boolean)).toEqual([2]);
  expect((await getTakingPart(app.db, id, { ...ALL, team: true }, recording, later)).readOnly).toBe(2);
  expect((await getUpdatesReach(app.db, id, ALL, recording, later)).find((u) => u.id === news)!.opened).toBe(2);
}));
