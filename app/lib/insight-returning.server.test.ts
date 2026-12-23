import { describe, expect, test } from "vitest";

import { rollUpAnalytics } from "./analytics-totals.server";
import { getRecording } from "./insight-funnels.server";
import { getReturning } from "./insight-returning.server";
import { getSources } from "./insight-sources.server";
import { readReturning, returningCounts, sortHeard } from "./insights";
import { connectTestApp, type TestApp } from "../test/app";
import type { Person } from "../test/factories";

const { inApp } = connectTestApp();
const ALL = { from: null, to: null, team: false };
const visit = (app: TestApp, edition: number, who: Person | null, at: Date, { route = "/members", props = {} }: { route?: string; props?: object } = {}) => app.db`
  insert into public.analytics_events (edition_id, profile_id, signed_in, name, route, props, at)
  values (${edition}, ${who?.id ?? null}, ${who !== null}, 'page_viewed', ${route}, ${app.db.json(props as never)}, ${at})
`;
const members = (app: TestApp, count: number) => Promise.all(Array.from({ length: count }, () => app.member()));

describe("coming in and coming back", () => {
  const since = new Date("2027-01-04T12:00:00Z");
  const now = new Date("2027-02-03T12:00:00Z");
  const person = (ticket: string, first: string | null = null, weeks: string[] = [], counted = true) => ({ ticket: new Date(ticket), first: first ? new Date(first) : null, weeks, counted });

  test("follows each person by whole weeks, from their own first one", () => {
    const { holders, came, soon, weeks } = readReturning(returningCounts([
      person("2027-01-05T12:00:00Z", "2027-01-05T13:00:00Z", ["2027-01-04", "2027-01-11", "2027-01-25"]),
      person("2027-01-05T12:00:00Z", "2027-01-19T13:00:00Z", ["2027-01-18"]),
      // First came this week, so no week after it is over; and turned counting off, so can't be followed.
      person("2027-01-30T12:00:00Z", "2027-02-02T12:00:00Z", ["2027-02-01"]),
      person("2027-01-05T12:00:00Z", "2027-01-06T13:00:00Z", ["2027-01-04"], false),
    ], since, now));
    expect({ holders, came, soon }).toEqual({ holders: 4, came: 4, soon: { day: 1, week: 2, later: 1 } });
    expect(weeks.slice(0, 4)).toEqual([{ reached: 2, back: 1 }, { reached: 1, back: 0 }, { reached: 1, back: 1 }, { reached: 0, back: 0 }]);
  });

  test("stops following people once Limicon is over", () => {
    const people = [person("2027-01-05T12:00:00Z", "2027-01-05T13:00:00Z", ["2027-01-04"])];
    expect(readReturning(returningCounts(people, since, now, "2027-01-15")).weeks.map((week) => week.reached)).toEqual([1, 0, 0, 0, 0, 0]);
  });

  test("says someone never came in only when that's known, and after a week", () => {
    expect(readReturning(returningCounts([
      person("2027-01-10T12:00:00Z"), person("2027-02-01T12:00:00Z"), person("2026-12-01T12:00:00Z"), person("2027-01-10T12:00:00Z", null, [], false),
    ], since, now))).toMatchObject({ came: 0, never: 1, waiting: 1, unknown: 2 });
  });

  test("counts ticket holders' visits, and keeps the counts once the events are gone", () => inApp(async (app) => {
    const { id, year } = await app.edition();
    const day = (date: string) => new Date(`${year}-${date}T15:00:00Z`);
    const [ada, grace, edith] = await members(app, 3) as [Person, Person, Person];
    const boss = await app.admin();
    await app.ticket(boss, "comp");
    await app.db`update public.tickets set created_at = ${day("03-01")} where edition_id = ${id}`;
    await app.db`update public.tickets set created_at = ${day("03-20")} where profile_id = ${edith.id}`;
    await visit(app, id, await app.person(), day("02-25"));
    for (const at of ["03-01", "03-02", "03-09"]) await visit(app, id, ada, day(at));
    await visit(app, id, grace, day("03-02"), { route: "/faq" });
    await visit(app, id, boss, day("03-02"));

    const now = day("03-22");
    const recording = await getRecording(app.db, id, now);
    const found = await getReturning(app.db, id, ALL, recording, now);
    expect(found).toMatchObject({ holders: 3, came: 1, never: 1, waiting: 1, unknown: 0, soon: { day: 1 } });
    expect(found!.weeks[0]).toEqual({ reached: 1, back: 1 });
    expect(await getReturning(app.db, id, { ...ALL, team: true }, recording, now)).toMatchObject({ holders: 4, came: 2 });
    expect(await getReturning(app.db, id, { ...ALL, from: day("03-10") }, recording, now)).toMatchObject({ holders: 1, waiting: 1 });

    await rollUpAnalytics(app.db, now);
    await rollUpAnalytics(app.db, day("08-01"));
    const over = await getRecording(app.db, id, day("08-01"));
    expect(over.over).toBe(true);
    expect(await getReturning(app.db, id, ALL, over)).toEqual(found);
    expect((await getReturning(app.db, id, { ...ALL, team: true }, over))!.holders).toBe(4);
    expect(await getReturning(app.db, id, { ...ALL, from: day("03-10") }, over)).toBeNull();
  }));
});

describe("where registrations come from", () => {
  test("sorts answers by their words, and counts one that names two in both", () => {
    const { answered, groups, other } = sortHeard(["My friend told me", "Instagram, and a colleague", "I attended in 2024", "GOOGLE", "The email newsletter", "Serendipity", "A podcast"]);
    expect({ answered, other }).toEqual({ answered: 7, other: 1 });
    expect(Object.fromEntries(groups.map((g) => [g.label, g.people]))).toEqual({
      "Came before": 1, "A friend or someone they know": 2, "Email or newsletter": 1, "Social media": 1, "Podcast or video": 1, "Web search or online": 1, "Another event or community": 0,
    });
  });

  test("counts arrivals from outside, answers and bought tiers", () => inApp(async (app) => {
    const { id, year } = await app.edition();
    const at = new Date(`${year}-03-02T15:00:00Z`);
    const [ada, grace, edith] = await members(app, 3) as [Person, Person, Person];
    const tiers = await app.db<{ id: number }[]>`insert into public.ticket_tiers (edition_id, name, price_cents, sort_order) values (${id}, 'Supporter', 9900, 901), (${id}, 'Unloved', 100, 902) returning id`;
    await app.db`update public.tickets set status = 'paid', tier_id = ${tiers[0]!.id} where edition_id = ${id} and profile_id in ${app.db([ada.id, grace.id])}`;
    await app.db`update public.tickets set status = 'comp' where edition_id = ${id} and profile_id = ${edith.id}`;
    await app.db`insert into public.registration_answers (profile_id, edition_id, question, answer) values (${ada.id}, ${id}, 'heard_about', 'My sister'), (${grace.id}, ${id}, 'heard_about', ' '), (${edith.id}, ${id}, 'hope', 'Instagram')`;
    for (const from of ["search", "search", "social", "limicon"]) await visit(app, id, null, at, { route: "/", props: { from } });
    await visit(app, id, ada, at, { route: "/", props: { from: "email" } });

    const recording = await getRecording(app.db, id, at);
    const sources = await getSources(app.db, id, ALL, recording);
    expect(sources).toMatchObject({ arrivals: { search: 2, social: 1, email: 0, other: 0 }, holders: 3, comped: 1, heard: { answered: 1, other: 0 } });
    expect(sources.tiers.filter((tier) => ["Supporter", "Unloved"].includes(tier.name))).toEqual([
      { name: "Supporter", priceCents: 9900, people: 2 }, { name: "Unloved", priceCents: 100, people: 0 },
    ]);

    await rollUpAnalytics(app.db, new Date(`${year}-04-01T12:00:00Z`));
    const later = new Date(`${year}-08-01T12:00:00Z`);
    await rollUpAnalytics(app.db, later);
    expect((await getSources(app.db, id, ALL, await getRecording(app.db, id, later))).arrivals).toEqual({ search: 2, social: 1, email: 0, other: 0 });
  }));
});
