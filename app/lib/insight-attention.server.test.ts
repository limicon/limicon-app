import { expect, test } from "vitest";

import { getAttentionFacts } from "./insight-attention.server";
import { getFunnel, getRecording } from "./insight-funnels.server";
import { needsAttention, type AttentionFacts } from "./insights";
import { connectTestApp } from "../test/app";

const { inApp } = connectTestApp();
const HOUR = 3600_000;
const FINE: AttentionFacts = {
  withoutLink: [], quiet: [], refused: [], links: { failed: 0, worked: 50 }, unpaid: { stopped: 0, of: 50 }, neverCame: { people: 0, of: 50 }, harvests: { sent: 0, of: 0 },
};
const keys = (facts: Partial<AttentionFacts>) => needsAttention({ ...FINE, ...facts }).map((item) => item.key);

test("raises nothing when all is well, or too few people are behind it", () => {
  expect(keys({})).toEqual([]);
  expect(keys({
    refused: [{ form: "session", field: "Title", people: 9, all: 9 }], links: { failed: 5, worked: 4 }, unpaid: { stopped: 9, of: 9 }, neverCame: { people: 9, of: 9 }, harvests: { sent: 0, of: 9 },
  })).toEqual([]);
});

test("raises each past its own threshold, most pressing first", () => {
  const facts: Partial<AttentionFacts> = {
    withoutLink: ["Breathwork"], quiet: ["A", "B"], refused: [{ form: "registration", field: "City", people: 10, all: 20 }, { form: "session", field: "Title", people: 10, all: 30 }],
    links: { failed: 2, worked: 10 }, unpaid: { stopped: 11, of: 50 }, neverCame: { people: 8, of: 50 }, harvests: { sent: 2, of: 10 },
  };
  expect(keys(facts)).toEqual(["link", "sign-in", "registration:City", "unpaid", "never", "quiet", "harvests"]);
  expect(keys({ unpaid: { stopped: 10, of: 50 }, links: { failed: 5, worked: 45 }, harvests: { sent: 3, of: 10 } })).toEqual([]);
  const [link, , city, , , quiet] = needsAttention({ ...FINE, ...facts });
  expect(link).toMatchObject({ text: "1 session starts in the next 48 hours without a meeting link.", names: ["Breathwork"], to: "/admin/insights/sessions" });
  expect(city!.text).toContain("“City” may be confusing: of the people whose registration form was sent back in the last 14 days, 10 of 20 (50%) had to fix it.");
  expect(quiet!.text).toBe("2 sessions in the next 7 days have no RSVPs.");
});

test("finds sessions, refused questions and failed links, leaving out the team and old ones", () => inApp(async (app) => {
  const { id, year } = await app.edition();
  const now = new Date(`${year}-03-10T17:00:00Z`);
  const from = (hours: number) => new Date(now.getTime() + hours * HOUR);
  const [ada, grace, boss] = [await app.member(), await app.member(), await app.admin()];
  const linkless = await app.session({ title: "No link", startsAt: from(10) });
  await app.db`update public.sessions set meeting_link = null where id = ${linkless}`;
  await app.rsvp(ada, linkless);
  await app.session({ title: "Quiet", startsAt: from(60) });
  // One ended long enough ago for its harvests to be missed, and one only yesterday.
  const [ended, yesterday] = [await app.session({ startsAt: from(-24 * 5) }), await app.session({ startsAt: from(-24) })];
  for (const who of [ada, grace]) await app.rsvp(who, ended);
  await app.rsvp(ada, yesterday);
  await app.db`insert into public.session_harvests (session_id, profile_id, takeaway) values (${ended}, ${ada.id}, 'Bees')`;
  const event = (name: string, props: object, at: Date, who: string | null) => app.db`
    insert into public.analytics_events (edition_id, profile_id, signed_in, name, props, at) values (${id}, ${who}, ${who !== null}, ${name}, ${app.db.json(props as never)}, ${at})
  `;
  for (const who of [ada, ada, grace, boss]) await event("form_rejected", { form: "session", fields: who === grace ? ["title", "date"] : ["title"] }, from(-24), who.id);
  await event("form_rejected", { form: "session", fields: ["length"] }, from(-24 * 20), ada.id);
  await event("sign_in_failed", { reason: "rejected" }, from(-1), null);
  await event("signed_in", {}, from(-1), ada.id);

  const recording = await getRecording(app.db, id, now);
  const { funnel } = await getFunnel(app.db, "registration", id, { from: null, to: null, team: false }, recording, now);
  const facts = await getAttentionFacts(app.db, id, false, recording, funnel, now);
  expect(facts).toMatchObject({
    withoutLink: ["No link"], quiet: ["Quiet"], links: { failed: 1, worked: 1 }, harvests: { sent: 1, of: 2 },
    refused: [{ form: "session", field: "Title", people: 2, all: 2 }, { form: "session", field: "Date", people: 1, all: 2 }],
  });
}));
