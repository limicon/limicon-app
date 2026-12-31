import { describe, expect, test } from "vitest";

import { factories, type Person } from "../test/factories";
import { rollUpAnalytics } from "./analytics-totals.server";
import type { Db } from "./db.server";
import { getFunnel, getHostingHelp, getRecording, getRefusedFields, getRegistrationTotals, type FunnelKey } from "./insight-funnels.server";
import { readFilters, type Funnel } from "./insights";
import { connectTestDb } from "./test-db";

const { inRolledBackTransaction } = connectTestDb();

const ALL = readFilters(new URLSearchParams());
const TEAM = readFilters(new URLSearchParams("team=1"));

/** A far-off Limicon from 20 to 28 March, after an earlier one, seen on 25 March. */
async function setUp(tx: Db) {
  const make = factories(tx);
  const { id, year } = await make.edition();
  await make.newEdition(year - 1);
  const on = (day: string) => new Date(`${year}-${day}T15:00:00Z`);
  const now = on("03-25");
  const event = (who: Person | null, name: string, at: Date, { route = null, props = {}, session = null }: { route?: string | null; props?: object; session?: string | null } = {}) => tx`
    insert into public.analytics_events (edition_id, profile_id, signed_in, name, route, session_id, at, props)
    values (${id}, ${who?.id ?? null}, ${who !== null}, ${name}, ${route}, ${session}, ${at}, ${tx.json(props as never)})
  `;
  const funnel = async (key: FunnelKey, filters = ALL, at = now) => getFunnel(tx, key, id, filters, await getRecording(tx, id, at), at);
  return { make, id, year, on, now, event, funnel };
}
const reached = (funnel: Funnel) => funnel.steps.map((s) => s.reached);

describe("the registration funnel", () => {
  type Steps = { signedIn?: Date; answers?: Date; checkout?: Date; ticket?: Date };
  async function registrant(tx: Db, make: ReturnType<typeof factories>, edition: number, account: Date, { signedIn, answers, checkout, ticket }: Steps = {}) {
    const who = await make.person();
    await tx`update public.profiles set created_at = ${account} where id = ${who.id}`;
    await tx`update auth.users set email_confirmed_at = ${signedIn ?? null}, last_sign_in_at = ${signedIn ?? null} where id = ${who.id}`;
    if (answers) await tx`insert into public.registration_answers (profile_id, edition_id, question, answer, answered_at) values (${who.id}, ${edition}, 'city', 'Oslo', ${answers})`;
    if (checkout) {
      const [order] = await tx<{ id: string }[]>`insert into public.orders (edition_id, buyer_id, status, created_at) values (${edition}, ${who.id}, 'pending', ${checkout}) returning id`;
      await tx`update public.change_log set at = ${checkout} where table_name = 'orders' and row_id = ${order!.id}`;
    }
    if (ticket) {
      await tx`update public.orders set status = 'paid', completed_at = ${ticket} where buyer_id = ${who.id}`;
      await tx`insert into public.tickets (profile_id, edition_id, status, created_at) values (${who.id}, ${edition}, 'paid', ${ticket})`;
    }
    return who;
  }

  test("counts people who stop at each step, in progress until their week is up", () => inRolledBackTransaction(async (tx) => {
    const { make, id, on, funnel } = await setUp(tx);
    const early = on("01-10");
    await registrant(tx, make, id, early);
    await registrant(tx, make, id, early, { signedIn: early });
    await registrant(tx, make, id, early, { signedIn: early, answers: early });
    await registrant(tx, make, id, early, { signedIn: early, answers: on("03-24") });
    await registrant(tx, make, id, early, { signedIn: early, answers: early, checkout: early });
    await registrant(tx, make, id, early, { signedIn: early, answers: early, checkout: early, ticket: early });
    const result = await funnel("registration");
    expect(reached(result.funnel)).toEqual([4, 2, 1, 1, null]);
    expect(result.funnel.gaps.map((g) => g && [g.stopped, g.inProgress])).toEqual([[1, 1], [1, 0], [0, 0], null]);
  }));

  test("people without an account count from their contact info until they connect an email", () => inRolledBackTransaction(async (tx) => {
    const { make, id, on, funnel } = await setUp(tx);
    const early = on("01-10");
    const guest = async (status: "pending" | "paid" | null, duplicateFor: string | null = null) => {
      const [row] = await tx<{ id: string }[]>`
        insert into public.guest_registrations (edition_id, first_name, last_name, created_at, duplicate_for) values (${id}, 'Ada', 'L', ${early}, ${duplicateFor}) returning id
      `;
      if (status) await tx`insert into public.orders (edition_id, guest_id, status, created_at, completed_at) values (${id}, ${row!.id}, ${status}, ${early}, ${status === "paid" ? early : null})`;
    };
    await guest(null);
    await guest("pending");
    await guest("paid");
    // Someone with a ticket who paid again is one person.
    await guest("paid", (await registrant(tx, make, id, early, { answers: early, checkout: early, ticket: early })).id);
    const result = await funnel("registration");
    expect(reached(result.funnel)).toEqual([4, 3, 2, 1, null]);
    expect(result.funnel.gaps.map((g) => g && g.stopped)).toEqual([1, 1, 1, null]);
  }));

  test("a restarted checkout counts once, from its first start", () => inRolledBackTransaction(async (tx) => {
    const { make, id, on, funnel } = await setUp(tx);
    const early = on("01-10");
    const who = await registrant(tx, make, id, early, { signedIn: early, answers: early, checkout: on("01-11") });
    await tx`update public.orders set created_at = ${on("03-24")} where buyer_id = ${who.id}`;
    expect((await funnel("registration")).funnel.gaps[1]).toEqual({ reached: 1, continued: 0, stopped: 1, inProgress: 0, unknown: 0 });
  }));

  test("leaves out comped people, the team, and accounts from before that haven't come back", () => inRolledBackTransaction(async (tx) => {
    const { make, id, year, on, funnel } = await setUp(tx);
    const early = on("01-10");
    const comped = await registrant(tx, make, id, early, { signedIn: early });
    await make.ticket(comped, "comp");
    const admin = await registrant(tx, make, id, early, { signedIn: early, answers: early });
    await tx`insert into public.admin_permissions (profile_id, permission) values (${admin.id}, 'full')`;
    const before = new Date(`${year - 1}-02-01T12:00:00Z`);
    await registrant(tx, make, id, before, { signedIn: before });
    await registrant(tx, make, id, before, { signedIn: before, answers: early });
    const result = await funnel("registration");
    expect(result.comped).toBe(1);
    expect(reached(result.funnel)).toEqual([1, 0, 0, 0, null]);
    expect(reached((await funnel("registration", TEAM)).funnel).slice(0, 2)).toEqual([2, 0]);
  }));

  test("shows who came in once that's recorded, and says when it can't tell", () => inRolledBackTransaction(async (tx) => {
    const { make, id, on, event, funnel } = await setUp(tx);
    const early = on("01-10");
    const buy = (ticket: Date) => registrant(tx, make, id, early, { signedIn: early, answers: early, checkout: early, ticket });
    const [came, , optedOut] = [await buy(on("03-01")), await buy(on("03-01")), await buy(on("03-01")), await buy(on("01-12"))];
    await tx`update public.profiles set count_visits = false where id = ${optedOut.id}`;
    await event(null, "page_viewed", on("02-20"), { route: "/faq" });
    await event(came, "page_viewed", on("03-02"), { route: "/members/schedule" });
    // One came, one stopped, and two can't be known: one opted out, the other's week ended before recording began.
    expect((await funnel("registration")).funnel.gaps[3]).toEqual({ reached: 4, continued: 1, stopped: 1, inProgress: 0, unknown: 2 });
  }));

  test("follows the people who started on the dates chosen", () => inRolledBackTransaction(async (tx) => {
    const { make, id, year, on, funnel } = await setUp(tx);
    await registrant(tx, make, id, on("01-10"), { answers: on("01-10") });
    await registrant(tx, make, id, on("01-10"), { answers: on("02-10"), checkout: on("02-20") });
    const { funnel: chosen } = await funnel("registration", readFilters(new URLSearchParams(`range=custom&from=${year}-02-01&to=${year}-02-10`)));
    expect(reached(chosen).slice(0, 2)).toEqual([1, 1]);
  }));

  test("totals around it count times, arrivals from elsewhere, and accounts since recording began", () => inRolledBackTransaction(async (tx) => {
    const { make, id, on, event } = await setUp(tx);
    await registrant(tx, make, id, on("01-10"), { signedIn: on("01-10") });
    await registrant(tx, make, id, on("03-02"), { signedIn: on("03-02") });
    await registrant(tx, make, id, on("03-02"));
    for (const from of ["search", "limicon"]) await event(null, "page_viewed", on("03-01"), { route: "/tickets", props: { width: "small", from } });
    await event(null, "sign_in_requested", on("03-01"), { props: { method: "google", ok: true } });
    await event(null, "sign_in_requested", on("03-01"), { props: { method: "email", ok: false } });
    await event(null, "sign_in_failed", on("03-01"), { props: { reason: "rejected" } });
    expect(await getRegistrationTotals(tx, id, ALL, on("03-01"))).toMatchObject({ ticketsPage: 2, arrivals: 1, accounts: 1, askedByEmail: 0, askedByGoogle: 1, askRefused: 1, failedRejected: 1, failedNoCode: 0 });
  }));

  test("names only the fields that stopped at least five people", () => inRolledBackTransaction(async (tx) => {
    const { make, id, on, event } = await setUp(tx);
    const refuse = (who: Person, fields: string[], form = "registration") => event(who, "form_rejected", on("03-01"), { props: { form, fields } });
    for (let i = 0; i < 5; i++) {
      const who = await make.person();
      await refuse(who, i ? ["city"] : ["city", "country"]);
      await refuse(who, ["city"]);
      await refuse(who, ["title"], "session");
    }
    expect(await getRefusedFields(tx, id, "registration", ALL)).toEqual({ fields: [{ field: "city", people: 5 }], hidden: 1 });
  }));
});

describe("the hosting funnel", () => {
  test("follows hosts from the guidelines to their feedback", () => inRolledBackTransaction(async (tx) => {
    const { make, id, on, now, funnel } = await setUp(tx);
    const host = async () => {
      const who = await make.person();
      await tx`insert into public.host_guideline_acceptances (profile_id, edition_id, accepted_at) values (${who.id}, ${id}, ${on("01-10")})`;
      return who;
    };
    const saved = async (who: Person, options: Parameters<typeof make.session>[0] = {}) => {
      const session = await make.session({ host: who, startsAt: on("03-21"), ...options });
      await tx`update public.sessions set created_by = ${who.id}, created_at = ${on("01-12")} where id = ${session}`;
      await tx`update public.change_log set at = ${on("01-12")} where table_name = 'sessions' and row_id = ${session}`;
      return session;
    };
    await host();
    const [drafter, deleter, noLink, upcoming, linked, inPerson, done] = [await host(), await host(), await host(), await host(), await host(), await host(), await host()];
    await saved(drafter, { published: false });
    await tx`delete from public.sessions where id = ${await saved(deleter, { published: false })}`;
    await saved(noLink, { meetingLink: null });
    await saved(upcoming, { meetingLink: null, startsAt: on("03-26"), title: "Needs a link" });
    // The link went in only after it started.
    const late = await saved(linked, { meetingLink: null });
    await tx`update public.sessions set meeting_link = 'https://meet.example.org/late' where id = ${late}`;
    await tx`update public.change_log set at = ${on("03-22")} where table_name = 'sessions' and row_id = ${late} and action = 'update' and new_row->>'meeting_link' is not null`;
    await saved(inPerson, { meetingLink: null, types: ["dialog", "in_person"] });
    const finished = await saved(done);
    await tx`insert into public.host_feedback (session_id, profile_id, experience, had_tensions) values (${finished}, ${done.id}, '{fun}', false)`;

    const { funnel: hosting } = await funnel("hosting");
    expect(reached(hosting)).toEqual([null, 8, 7, 5, 2, 1]);
    expect(hosting.gaps.map((g) => g && [g.stopped, g.inProgress])).toEqual([null, [1, 0], [2, 0], [2, 1], [0, 1]]);
    expect((await getHostingHelp(tx, id, now)).withoutLink.map((s) => s.title)).toEqual(["Needs a link"]);
  }));

  test("someone who accepted the guidelines must have opened the page, recorded or not", () => inRolledBackTransaction(async (tx) => {
    const { make, id, on, event, funnel } = await setUp(tx);
    const [looked, accepted] = [await make.person(), await make.person()];
    await tx`insert into public.host_guideline_acceptances (profile_id, edition_id, accepted_at) values (${accepted.id}, ${id}, ${on("01-10")})`;
    await event(looked, "page_viewed", on("02-01"), { route: "/members/host" });
    expect(reached((await funnel("hosting")).funnel).slice(0, 2)).toEqual([2, 1]);
  }));
});

describe("the attending funnel", () => {
  test("follows ticket holders, and leaves out those who joined another way", () => inRolledBackTransaction(async (tx) => {
    const { make, id, on, event, funnel } = await setUp(tx);
    const session = await make.session({ startsAt: on("03-10") });
    const join = (who: Person, markedBy: Person | null = null) => tx`insert into public.session_attendance (session_id, profile_id, joined_at, marked_by) values (${session}, ${who.id}, ${on("03-10")}, ${markedBy?.id ?? null})`;
    const [browser, joiner, invited, ticked, visitor] = [await make.member(), await make.member(), await make.member(), await make.member(), await make.person()];
    for (const who of [browser, joiner, ticked, visitor]) await event(who, "page_viewed", on("03-09"), { route: "/members/schedule" });
    await event(joiner, "page_viewed", on("03-09"), { route: "/members/schedule/:sessionId", session });
    await join(joiner);
    await join(invited);
    await join(ticked, joiner);
    const { funnel: attending } = await funnel("attending");
    expect(reached(attending)).toEqual([3, 1, 1, 0]);
    expect(attending.skipped).toBe(1);
    // Everyone has until a week after Limicon, and a week after the session for its harvest.
    expect(attending.gaps.map((g) => [g!.stopped, g!.inProgress])).toEqual([[0, 2], [0, 0], [1, 0]]);
    expect((await funnel("attending", ALL, on("04-05"))).funnel.gaps[0]!.stopped).toBe(2);
  }));
});

test("the daily job keeps each funnel, the same when run twice, and it outlives the events", () => inRolledBackTransaction(async (tx) => {
  const { make, id, year, on, event, funnel } = await setUp(tx);
  const [ada, admin] = [await make.member(), await make.admin()];
  await make.ticket(admin);
  for (const who of [ada, admin]) await event(who, "page_viewed", on("03-09"), { route: "/members/schedule" });
  const stored = () => tx`select name, dimension, team, people from public.analytics_totals where edition_id = ${id} and name like 'funnel_%' order by 1, 2, 3`;
  await rollUpAnalytics(tx, on("04-20"));
  const first = await stored();
  expect(first.filter((r) => r.name === "funnel_attending" && r.dimension === "schedule:stopped")).toMatchObject([{ team: false, people: 1 }, { team: true, people: 1 }]);
  await rollUpAnalytics(tx, on("04-20"));
  expect(await stored()).toEqual(first);
  const live = await funnel("attending", TEAM, on("04-20"));
  expect(live.stored).toBe(false);

  const later = on("08-01");
  await rollUpAnalytics(tx, later);
  expect(await tx`select 1 from public.analytics_events where edition_id = ${id}`).toHaveLength(0);
  expect(await stored()).toEqual(first);
  expect(await funnel("attending", TEAM, later)).toEqual({ ...live, stored: true });
  // Dates chosen within a finished edition can't use the totals, so its recorded steps have no figures.
  expect(reached((await funnel("attending", readFilters(new URLSearchParams(`range=custom&from=${year}-01-01`)), later)).funnel)).toEqual([null, null, 0, 0]);
}));

test("the daily job keeps the funnels before deleting events even if it never ran while they were fresh", () => inRolledBackTransaction(async (tx) => {
  const { make, id, on, event, funnel } = await setUp(tx);
  await event(await make.member(), "page_viewed", on("03-09"), { route: "/members/schedule" });
  await rollUpAnalytics(tx, on("08-01"));
  expect(await tx`select 1 from public.analytics_events where edition_id = ${id}`).toHaveLength(0);
  expect(reached((await funnel("attending", ALL, on("08-01"))).funnel)[0]).toBe(1);
}));
