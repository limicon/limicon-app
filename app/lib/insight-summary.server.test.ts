import { expect, test } from "vitest";

import { rollUpAnalytics } from "./analytics-totals.server";
import { getRecording } from "./insight-funnels.server";
import { getSummary } from "./insight-summary.server";
import { connectTestApp, type TestApp } from "../test/app";
import type { Person } from "../test/factories";

const { inApp } = connectTestApp();

// A Wednesday, so this week began on Monday the 8th. Toronto is five hours behind UTC.
const NOW = new Date("2027-03-10T17:00:00Z");
const ago = (days: number) => new Date(NOW.getTime() - days * 86_400_000);

const came = (app: TestApp, edition: number, who: Person, at: Date, route = "/members") => app.db`
  insert into public.analytics_events (edition_id, profile_id, signed_in, name, route, at) values (${edition}, ${who.id}, true, 'page_viewed', ${route}, ${at})
`;
const summaryOf = async (app: TestApp, edition: number, team = false, now = NOW) => getSummary(app.db, edition, { team }, await getRecording(app.db, edition, now), now);
const weekOf = (weekly: { weekOf: string; count: number | null }[], day: string) => weekly.find((w) => w.weekOf === day)?.count;

test("counts each person once however often they came, and the week before apart", () => inApp(async (app) => {
  const { id } = await app.edition();
  const [ada, grace, edith, opted] = [await app.member(), await app.member(), await app.member(), await app.member()];
  await app.db`update public.profiles set count_visits = false where id = ${opted.id}`;
  await came(app, id, ada, ago(20));
  // The last 7 days touch two weeks: Ada came in both.
  await came(app, id, ada, ago(1));
  await came(app, id, ada, ago(4), "/members/schedule");
  await came(app, id, grace, ago(9));
  await came(app, id, edith, ago(1), "/tickets");
  await came(app, id, await app.person(), ago(1));
  const { measures, members, counted } = await summaryOf(app, id);
  expect({ members, counted }).toEqual({ members: 4, counted: 3 });
  expect(measures.active).toMatchObject({ lastWeek: 1, weekBefore: 1 });
  expect(measures.active.weekly).toHaveLength(12);
  expect(measures.active.weekly.at(-1)).toEqual({ weekOf: "2027-03-08", count: 1 });
  expect(weekOf(measures.active.weekly, "2027-03-01")).toBe(2);
  // Recording began in the week of 15 February. Earlier weeks have no figure, rather than nobody.
  expect(weekOf(measures.active.weekly, "2027-02-15")).toBe(1);
  expect(weekOf(measures.active.weekly, "2027-02-08")).toBeNull();
}));

test("has no active figure until recording begins, and no comparison until it has run two weeks", () => inApp(async (app) => {
  const { id } = await app.edition();
  const ada = await app.member();
  expect((await summaryOf(app, id)).measures.active).toMatchObject({ lastWeek: null, weekBefore: null });
  await came(app, id, ada, ago(10));
  expect((await summaryOf(app, id)).measures.active).toMatchObject({ lastWeek: 0, weekBefore: null });
}));

test("counts tickets, sessions, RSVPs and harvests by the week they happened, the team only when asked", () => inApp(async (app) => {
  const { id } = await app.edition();
  const [ada, grace, boss] = [await app.member(), await app.member(), await app.admin()];
  await app.ticket(boss, "comp");
  await app.db`update public.tickets set created_at = ${ago(10)} where edition_id = ${id}`;
  // 11 p.m. on Sunday in Toronto is already Monday in UTC.
  await app.db`update public.tickets set created_at = '2027-03-08T04:00:00Z' where profile_id = ${ada.id}`;
  const past = await app.session({ startsAt: ago(3) });
  const [ahead, draft] = [await app.session({ startsAt: ago(-5) }), await app.session({ startsAt: ago(-5), published: false })];
  await app.db`update public.sessions set created_by = ${boss.id} where id = ${ahead}`;
  await app.db`update public.change_log set at = ${ago(8)} where table_name = 'sessions' and row_id in (${past}, ${ahead}, ${draft})`;
  for (const who of [ada, grace, boss]) await app.rsvp(who, past);
  await app.rsvp(ada, ahead, "waitlisted");
  await app.db`update public.session_rsvps set created_at = ${ago(6)}`;
  await app.db`insert into public.session_harvests (session_id, profile_id, one_word, submitted_at) values (${past}, ${ada.id}, 'Alive', ${ago(2)})`;

  const own = await summaryOf(app, id);
  expect(own).toMatchObject({ members: 2, sessions: 1, rsvps: 3, harvestsOwed: 2, harvestsSent: 1 });
  expect(own.measures).toMatchObject({
    tickets: { lastWeek: 1, weekBefore: 1 }, sessions: { lastWeek: 0, weekBefore: 1 }, rsvps: { lastWeek: 3, weekBefore: 0 }, harvests: { lastWeek: 1, weekBefore: 0 },
  });
  expect(weekOf(own.measures.tickets.weekly, "2027-03-01")).toBe(1);
  expect(weekOf(own.measures.tickets.weekly, "2027-02-22")).toBe(1);
  expect(weekOf(own.measures.harvests.weekly, "2027-03-08")).toBe(1);
  expect(await summaryOf(app, id, true)).toMatchObject({ members: 3, sessions: 2, rsvps: 4, harvestsOwed: 3 });
}));

test("keeps the weekly active members once the events are gone", () => inApp(async (app) => {
  const { id, year } = await app.edition();
  const during = (day: number) => new Date(`${year}-03-${day}T15:00:00Z`);
  const [ada, grace] = [await app.member(), await app.member()];
  await came(app, id, ada, during(21));
  await came(app, id, ada, during(21));
  await came(app, id, grace, during(21));
  await rollUpAnalytics(app.db, during(23));
  await rollUpAnalytics(app.db, during(23));
  const later = new Date(`${year}-08-01T12:00:00Z`);
  await rollUpAnalytics(app.db, later);
  const { current, measures } = await summaryOf(app, id, false, later);
  expect(current).toBe(false);
  expect(measures.active).toMatchObject({ lastWeek: null, weekBefore: null });
  expect(measures.active.weekly.map((w) => w.count).filter(Boolean)).toEqual([2]);
}));
