import { expect, test } from "vitest";

import { getDemand } from "./insight-demand.server";
import { connectTestApp, type TestApp } from "../test/app";
import type { Person } from "../test/factories";

const { inApp } = connectTestApp();
const ALL = { from: null, to: null, team: false };
const HOUR = 3600_000;
const members = (app: TestApp, count: number) => Promise.all(Array.from({ length: count }, () => app.member()));

const came = (app: TestApp, session: string, who: Person, by: Person | null = null) => app.db`insert into public.session_attendance (session_id, profile_id, marked_by) values (${session}, ${who.id}, ${by?.id ?? null})`;
/** Removes an RSVP as `actor`, as the change log keeps it. */
async function cancel(app: TestApp, session: string, who: Person, actor: Person, at: Date) {
  await app.db`select set_config('app.actor', ${actor.id}, true)`;
  await app.db`delete from public.session_rsvps where session_id = ${session} and profile_id = ${who.id}`;
  await app.db`select set_config('app.actor', '', true)`;
  await app.db`update public.change_log set at = ${at} where table_name = 'session_rsvps' and old_row->>'session_id' = ${session} and old_row->>'profile_id' = ${who.id}`;
}

test("counts what's offered, wanted, cancelled and come to", () => inApp(async (app) => {
  const { id, year } = await app.edition();
  const now = new Date(`${year}-03-10T17:00:00Z`);
  const from = (hours: number) => new Date(now.getTime() + hours * HOUR);
  const [host, ada, grace, edith, dropIn] = await members(app, 5) as [Person, Person, Person, Person, Person];
  const boss = await app.admin();
  await app.ticket(boss, "comp");

  const past = await app.session({ host, types: ["practice", "fun"], startsAt: from(-48) });
  const met = await app.session({ host, types: ["dialog", "in_person"], startsAt: from(-24) });
  const soon = await app.session({ host, types: ["practice"], startsAt: from(72), title: "Quiet one" });
  const later = await app.session({ host, types: ["practice"], startsAt: from(24 * 10) });
  await app.session({ host, published: false, startsAt: from(24) });
  for (const who of [ada, grace, boss]) await app.rsvp(who, past);
  for (const who of [ada, edith]) await app.rsvp(who, met);
  await came(app, past, ada);
  await came(app, past, dropIn, host);
  await came(app, met, ada, host);
  // Two take back their own, one in the last day; one changes their mind again; a host's removal isn't cancelling.
  for (const who of [ada, grace, edith, dropIn]) await app.rsvp(who, later);
  await cancel(app, later, ada, ada, from(24 * 9.5));
  await cancel(app, later, grace, grace, from(1));
  await cancel(app, later, edith, edith, from(1));
  await app.rsvp(edith, later);
  await cancel(app, later, dropIn, host, from(1));

  const demand = await getDemand(app.db, id, ALL, now);
  expect(demand).toMatchObject({
    all: { sessions: 4, rsvps: 5, came: 1, expected: 2 }, empty: 1, members: 5, going: 3, cancelled: 2, cancelledLate: 1, dropIns: 1,
    quiet: [{ id: soon, title: "Quiet one" }],
  });
  const type = (label: string) => demand.byType.find((row) => row.label === label);
  expect(type("Practice/Ritual")).toMatchObject({ sessions: 3, rsvps: 3 });
  expect(type("Fun!")).toMatchObject({ sessions: 1, rsvps: 2, came: 1, expected: 2 });
  expect(type("In-Person")).toMatchObject({ sessions: 1, rsvps: 2, expected: 0 });
  expect(type("Limicon Meta")).toMatchObject({ sessions: 0 });

  expect((await getDemand(app.db, id, { ...ALL, team: true }, now)).all.rsvps).toBe(6);
  expect(await getDemand(app.db, id, { ...ALL, from: now }, now)).toMatchObject({ all: { sessions: 2, rsvps: 1 }, going: 1, dropIns: 0 });
}));

test("puts a session on Toronto's day and time", () => inApp(async (app) => {
  const { id } = await app.edition();
  // 2 am on Tuesday in UTC is still Monday evening in Toronto.
  await app.session({ startsAt: "2027-01-05T02:00:00Z" });
  const { byWeekday, byTime } = await getDemand(app.db, id, ALL);
  expect(byWeekday.filter((row) => row.sessions).map((row) => row.label)).toEqual(["Monday"]);
  expect(byTime.filter((row) => row.sessions).map((row) => row.label)).toEqual(["6 pm to midnight"]);
}));
