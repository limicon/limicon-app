import { expect, test } from "vitest";

import { rollUpAnalytics } from "./analytics-totals.server";
import { getFormUse, getOwnForms } from "./insight-forms.server";
import { getRecording } from "./insight-funnels.server";
import { connectTestApp, type TestApp } from "../test/app";
import type { Person } from "../test/factories";

const { inApp } = connectTestApp();
const ALL = { from: null, to: null, team: false };
const HOUR = 3600_000;

const rsvp = (app: TestApp, session: string, who: Person, status = "registered") => app.db`insert into public.session_rsvps (session_id, profile_id, status) values (${session}, ${who.id}, ${status})`;
const harvest = (app: TestApp, session: string, who: Person, at: Date) => app.db`insert into public.session_harvests (session_id, profile_id, takeaway, submitted_at) values (${session}, ${who.id}, 'Mine', ${at})`;
const opened = (app: TestApp, edition: number, session: string, who: Person, at: Date, form = "harvest") => app.db`
  insert into public.analytics_events (edition_id, profile_id, signed_in, name, route, session_id, props, at)
  values (${edition}, ${who.id}, true, 'page_viewed', '/members/feedback/:kind/:sessionId', ${session}, ${app.db.json({ width: "small", form })}, ${at})
`;
const members = (app: TestApp, count: number) => Promise.all(Array.from({ length: count }, () => app.member()));

test("puts each form asked for where it got to, and counts who sent one unasked apart", () => inApp(async (app) => {
  const { id, year } = await app.edition();
  const now = new Date(`${year}-03-20T17:00:00Z`);
  const ended = new Date(`${year}-03-10T17:00:00Z`);
  const after = (hours: number) => new Date(ended.getTime() + hours * HOUR);
  const [host, soon, late, drafting, looked, never, uncounted, waiting, dropIn] = await members(app, 9) as Person[] as [Person, Person, Person, Person, Person, Person, Person, Person, Person];
  const session = await app.session({ host, startsAt: after(-1), minutes: 60 });
  for (const who of [soon, late, drafting, looked, never, uncounted]) await rsvp(app, session, who);
  await rsvp(app, session, waiting, "waitlisted");
  await app.db`update public.profiles set count_visits = false where id = ${uncounted.id}`;
  await harvest(app, session, soon, after(5));
  await harvest(app, session, late, after(24 * 8));
  await harvest(app, session, dropIn, after(5));
  await app.db`insert into public.feedback_drafts (kind, session_id, profile_id, answers) values ('harvest', ${session}, ${drafting.id}, '{}')`;
  // Recording was on before the session ended.
  await app.db`insert into public.analytics_events (edition_id, profile_id, signed_in, name, route, at) values (${id}, ${host.id}, true, 'page_viewed', '/members', ${after(-48)})`;
  for (const who of [drafting, looked]) await opened(app, id, session, who, after(6));
  // Opening one form about a session isn't opening the other.
  await opened(app, id, session, host, after(6), "content");

  const recording = await getRecording(app.db, id, now);
  const [hosting, harvests, content] = await getFormUse(app.db, id, ALL, recording, now);
  expect(harvests).toEqual({
    kind: "harvest", asked: 6, outcomes: { sent: 2, draft: 1, opened: 1, unopened: 1, unknown: 1 }, sent: { day: 1, three_days: 0, week: 0, later: 1 }, recent: 0, unasked: 1,
  });
  expect(hosting).toMatchObject({ asked: 1, outcomes: { unopened: 1, opened: 0 } });
  expect(content).toMatchObject({ asked: 1, outcomes: { opened: 1, unopened: 0 } });

  // The same, while it may still come, on dates that leave it out, and before it ends.
  expect((await getFormUse(app.db, id, ALL, recording, after(48)))[0]).toMatchObject({ recent: 1 });
  expect((await getFormUse(app.db, id, { ...ALL, from: after(24) }, recording, now))[1]).toMatchObject({ asked: 0, unasked: 0 });
  expect((await getFormUse(app.db, id, ALL, recording, after(-1)))[1]!.asked).toBe(0);
}));

test("doesn't take an unrecorded form for one nobody opened", () => inApp(async (app) => {
  const { id, year } = await app.edition();
  await app.session({ host: await app.member(), startsAt: new Date(`${year}-03-10T17:00:00Z`) });
  const [host] = await getFormUse(app.db, id, ALL, { since: null, over: false }, new Date(`${year}-03-20T17:00:00Z`));
  expect(host).toMatchObject({ asked: 1, outcomes: { unknown: 1, unopened: 0 } });
}));

test("comes from the kept totals once the events are gone, the team still apart", () => inApp(async (app) => {
  const { id, year } = await app.edition();
  const at = new Date(`${year}-03-21T15:00:00Z`);
  const [host, guest] = await members(app, 2) as [Person, Person];
  const boss = await app.admin();
  await app.ticket(boss, "comp");
  const session = await app.session({ host, startsAt: at });
  for (const who of [guest, boss]) await rsvp(app, session, who);
  await app.db`insert into public.analytics_events (edition_id, profile_id, signed_in, name, route, at) values (${id}, ${host.id}, true, 'page_viewed', '/members', ${at})`;
  for (const who of [guest, boss]) await opened(app, id, session, who, new Date(at.getTime() + 2 * HOUR));
  await rollUpAnalytics(app.db, new Date(`${year}-04-05T12:00:00Z`));
  const later = new Date(`${year}-12-01T12:00:00Z`);
  await rollUpAnalytics(app.db, later);
  expect(await app.db`select 1 from public.analytics_events where edition_id = ${id}`).toHaveLength(0);
  const recording = await getRecording(app.db, id, later);
  expect(recording.over).toBe(true);
  expect((await getFormUse(app.db, id, ALL, recording, later))[1]).toMatchObject({ asked: 1, outcomes: { opened: 1 } });
  expect((await getFormUse(app.db, id, { ...ALL, team: true }, recording, later))[1]).toMatchObject({ asked: 2, outcomes: { opened: 2 } });
}));

test("counts answers to the forms the team made", () => inApp(async (app) => {
  const now = new Date();
  const [form] = await app.db<{ id: string }[]>`insert into public.custom_forms (slug, title) values ('zz-insights', 'Zz insights') returning id`;
  const [ada, boss] = [await app.member(), await app.admin()];
  for (const [who, days] of [[ada, 1], [ada, 20], [boss, 1]] as const) await app.db`insert into public.custom_form_responses (form_id, profile_id, created_at) values (${form!.id}, ${who.id}, ${new Date(now.getTime() - days * 24 * HOUR)})`;
  const count = async (team: boolean) => (await getOwnForms(app.db, { ...ALL, team }, now)).find((f) => f.id === form!.id);
  expect(await count(false)).toEqual({ id: form!.id, title: "Zz insights", shown: true, answers: 2, lastWeek: 1 });
  expect(await count(true)).toMatchObject({ answers: 3, lastWeek: 2 });
}));
