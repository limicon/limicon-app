import { describe, expect, test } from "vitest";

import { connectTestApp, type Page, type TestApp } from "../../test/app";
import type { Person } from "../../test/factories";

const { inApp } = connectTestApp();

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const fromNow = (ms: number) => new Date(Date.now() + ms);
const titles = (page: Page) => page.data("routes/members/schedule").sessions.map((session: { title: string }) => session.title);
const goingTo = async (app: TestApp, id: string) =>
  (await app.db<{ profile_id: string; status: string }[]>`select profile_id, status from public.session_rsvps where session_id = ${id} order by created_at`).map((row) => [row.profile_id, row.status]);

/** A draft with everything publishing needs, on the current Limicon's second day. */
async function draftOf(app: TestApp, host: Person, title = "Ready draft") {
  const { year } = await app.edition();
  return app.session({ host, title, published: false, startsAt: `${year}-03-21T12:00:00Z` });
}

describe("the schedule", () => {
  test("shows published sessions of this Limicon only, and past ones under their own view", () => inApp(async (app) => {
    const [ada, grace] = [await app.member(), await app.member()];
    const other = await app.newEdition(2200 + Math.floor(Math.random() * 700));
    await app.session({ host: grace, title: "Next week" });
    await app.session({ host: grace, title: "Under way", startsAt: fromNow(-10 * MINUTE) });
    await app.session({ host: grace, title: "Over", startsAt: fromNow(-3 * HOUR) });
    await app.session({ host: ada, title: "Ada's draft", published: false });
    await app.session({ host: grace, title: "Another Limicon's", editionId: other.id });
    expect(titles(await app.as(ada).get("/members/schedule"))).toEqual(["Under way", "Next week"]);
    expect(titles(await app.as(ada).get("/members/schedule?when=past"))).toEqual(["Over"]);
  }));

  test("an unknown session type or view is ignored, and a search with no match says so", () => inApp(async (app) => {
    const ada = await app.member();
    await app.session({ title: "Grief circle", types: ["practice"] });
    expect(titles(await app.as(ada).get("/members/schedule?type=nonsense&view=nonsense"))).toEqual(["Grief circle"]);
    expect(titles(await app.as(ada).get("/members/schedule?type=practice&q=%20grief%20"))).toEqual(["Grief circle"]);
    const none = await app.as(ada).get("/members/schedule?type=fun");
    expect(titles(none)).toEqual([]);
    expect(none.text).toContain("No sessions match.");
  }));

  test("opens on the layout the member picked last, and one member's pick isn't another's", () => inApp(async (app) => {
    const [ada, grace] = [await app.member(), await app.member()];
    const layout = async (who: Person, path = "/members/schedule") => (await app.as(who).get(path)).data("routes/members/schedule").filters.layout;
    expect(await layout(ada)).toBe("list");
    expect(await layout(ada, "/members/schedule?layout=month&date=2027-03-17")).toBe("month");
    expect([await layout(ada), await layout(grace)]).toEqual(["month", "list"]);
  }));

  test("the calendar views show the days asked for, and fall back when the date isn't one", () => inApp(async (app) => {
    const ada = await app.member();
    const { year } = await app.edition();
    await app.session({ title: "On the 21st", startsAt: `${year}-03-21T15:00:00Z` });
    await app.session({ title: "On the 25th", startsAt: `${year}-03-25T15:00:00Z` });
    expect(titles(await app.as(ada).get(`/members/schedule?layout=3day&date=${year}-03-20`))).toEqual(["On the 21st"]);
    expect(titles(await app.as(ada).get(`/members/schedule?layout=month&date=${year}-03-02`))).toEqual(["On the 21st", "On the 25th"]);
    const fallback = await app.as(ada).get("/members/schedule?layout=3day&date=2027-99-99");
    expect(fallback.data("routes/members/schedule").filters.date).toBe(`${year}-03-20`);
  }));

  test("My Schedule has what the member is going to, hosting or waiting for, and marks two at once", () => inApp(async (app) => {
    const [ada, grace] = [await app.member(), await app.member()];
    const at = fromNow(48 * HOUR);
    const [talk, hosted, waiting] = [
      await app.session({ host: grace, title: "Talk", startsAt: at }),
      await app.session({ host: ada, title: "Mine", startsAt: at }),
      await app.session({ host: grace, title: "Waiting", startsAt: at }),
    ];
    await app.session({ host: grace, title: "Not going", startsAt: at });
    await app.rsvp(ada, talk);
    await app.rsvp(ada, waiting, "waitlisted");
    const { sessions } = (await app.as(ada).get("/members/schedule?view=mine")).data("routes/members/schedule");
    const seen = Object.fromEntries(sessions.map((s: any) => [s.id, [s.myRsvp, s.clashes ?? []]]));
    expect(seen).toEqual({ [talk]: ["registered", ["Mine"]], [hosted]: ["hosting", ["Talk"]], [waiting]: ["waitlisted", []] });
  }));

  test("its version changes when a session joins the calendar, for open pages to notice", () => inApp(async (app) => {
    const ada = await app.member();
    const version = async () => (await app.as(ada).get("/members/schedule/version")).json().version;
    const before = await version();
    expect(await version()).toBe(before);
    await app.session();
    expect(await version()).not.toBe(before);
  }));
});

describe("publishing a draft from Hosting", () => {
  test("lists the member's own drafts, and publishing one says so and keeps the page's filters", () => inApp(async (app) => {
    const [ada, grace] = [await app.member(), await app.member()];
    const id = await draftOf(app, ada);
    await draftOf(app, grace, "Grace's draft");
    const page = await app.as(ada).get("/members/schedule?view=hosting");
    expect(page.data("routes/members/schedule").drafts.map((draft: { title: string }) => draft.title)).toEqual(["Ready draft"]);

    const published = await app.as(ada).post("/members/schedule?view=hosting&layout=list", { intent: "publish", sessionId: id });
    expect(published.location).toBe(`/members/schedule?view=hosting&layout=list&published=${id}`);
    const after = await app.as(ada).get(published.location!);
    expect(after.text).toContain("“Ready draft” is on the calendar now.");
    expect(titles(after)).toEqual(["Ready draft"]);
  }));

  test("someone else's draft isn't found, and stays a draft", () => inApp(async (app) => {
    const [ada, eve] = [await app.member(), await app.member()];
    const id = await draftOf(app, ada);
    for (const sessionId of [id, "nonsense", ""]) {
      expect((await app.as(eve).post("/members/schedule", { intent: "publish", sessionId })).status).toBe(404);
    }
    const [row] = await app.db`select published from public.sessions where id = ${id}`;
    expect(row!.published).toBe(false);
    // The message shown after publishing names only the viewer's own sessions.
    const page = await app.as(eve).get(`/members/schedule?view=hosting&published=${id}`);
    expect(page.text).not.toContain("Ready draft");
  }));

  test("says everything the draft still needs, and changes nothing", () => inApp(async (app) => {
    const ada = await app.member();
    const id = await app.session({ host: ada, title: "Bare", types: [], published: false, startsAt: fromNow(-HOUR) });
    const page = await app.as(ada).post("/members/schedule?view=hosting", { intent: "publish", sessionId: id });
    expect(page.actionData).toEqual({
      sessionId: id,
      problems: ["Choose at least one session type besides In-Person to publish.", "Choose a date within the event."],
    });
    expect(page.text).toContain("Choose a date within the event.");
    const [row] = await app.db`select published from public.sessions where id = ${id}`;
    expect(row!.published).toBe(false);
  }));

  test("a session that's over can't be put through it again", () => inApp(async (app) => {
    const ada = await app.member();
    const id = await app.session({ host: ada, startsAt: fromNow(-3 * HOUR) });
    const grace = await app.member();
    await app.rsvp(grace, id);
    expect((await app.as(ada).post("/members/schedule", { intent: "publish", sessionId: id })).actionData.problems).toHaveLength(1);
    expect(await goingTo(app, id)).toEqual([[grace.id, "registered"]]);
  }));

  test("an intent it doesn't know does nothing", () => inApp(async (app) => {
    const ada = await app.member();
    const id = await draftOf(app, ada);
    expect((await app.as(ada).post("/members/schedule", { intent: "unpublish", sessionId: id })).actionData).toBeNull();
    const [row] = await app.db`select published from public.sessions where id = ${id}`;
    expect(row!.published).toBe(false);
  }));
});

describe("a session's page", () => {
  test("never shows the meeting's own address, and gives the Join link only to people with a place", () => inApp(async (app) => {
    const [host, going, waiting, passing] = [await app.member(), await app.member(), await app.member(), await app.member()];
    const id = await app.session({ host, meetingLink: "https://meet.example.org/secret-room" });
    await app.rsvp(going, id);
    await app.rsvp(waiting, id, "waitlisted");
    const joinUrl = async (who: Person) => {
      const page = await app.as(who).get(`/members/schedule/${id}`);
      expect(page.html).not.toContain("secret-room");
      return page.data("routes/members/schedule-session").joinUrl;
    };
    const link = `http://localhost:5173/members/schedule/${id}/join`;
    expect([await joinUrl(host), await joinUrl(going), await joinUrl(waiting), await joinUrl(passing)]).toEqual([link, link, null, null]);
  }));

  test("offers Edit to its hosts and admins until it ends", () => inApp(async (app) => {
    const [host, member, admin] = [await app.member(), await app.member(), await app.admin()];
    const [ahead, over] = [await app.session({ host }), await app.session({ host, startsAt: fromNow(-3 * HOUR) })];
    const offered = async (who: Person, id: string) => (await app.as(who).get(`/members/schedule/${id}`)).html.includes(`/members/host/${id}`);
    expect([await offered(host, ahead), await offered(admin, ahead), await offered(member, ahead)]).toEqual([true, true, false]);
    expect([await offered(host, over), await offered(admin, over)]).toEqual([false, false]);
  }));

  test("once over, sends hosts to their feedback and everyone else to the harvest", () => inApp(async (app) => {
    const [host, member] = [await app.member(), await app.member()];
    const id = await app.session({ host, startsAt: fromNow(-3 * HOUR) });
    expect((await app.as(host).get(`/members/schedule/${id}`)).html).toContain(`/members/feedback/host/${id}`);
    const seen = await app.as(member).get(`/members/schedule/${id}`);
    expect(seen.html).toContain(`/members/feedback/harvest/${id}`);
    expect(seen.html).not.toContain(`/members/feedback/host/${id}`);
  }));

  test("isn't found for a draft, another Limicon's session or an address that isn't one", () => inApp(async (app) => {
    const host = await app.member();
    const other = await app.newEdition(2200 + Math.floor(Math.random() * 700));
    const [draft, elsewhere] = [await app.session({ host, published: false }), await app.session({ host, editionId: other.id })];
    for (const id of [draft, elsewhere, crypto.randomUUID(), "nonsense", "-".repeat(36)]) {
      expect((await app.as(host).get(`/members/schedule/${id}`)).status).toBe(404);
    }
  }));
});

describe("RSVPs", () => {
  test("a full session waitlists, and a cancelled place goes to whoever has waited longest", () => inApp(async (app) => {
    const [host, ada, bo, cy] = [await app.member(), await app.member(), await app.member(), await app.member()];
    const id = await app.session({ host });
    await app.db`update public.sessions set max_participants = 1, waitlist_enabled = true where id = ${id}`;
    const outcomes = [];
    for (const [n, who] of [ada, bo, cy].entries()) {
      outcomes.push((await app.as(who).post(`/members/schedule/${id}`)).actionData.outcome);
      await app.db`update public.session_rsvps set created_at = ${fromNow(n * MINUTE - HOUR)} where session_id = ${id} and profile_id = ${who.id}`;
    }
    expect(outcomes).toEqual(["registered", "waitlisted", "waitlisted"]);
    expect((await app.as(ada).post(`/members/schedule/${id}`, { intent: "cancel" })).actionData).toEqual({ outcome: "cancelled" });
    expect(await goingTo(app, id)).toEqual([[bo.id, "registered"], [cy.id, "waitlisted"]]);
  }));

  test("RSVP and Join gives the link only to someone who gets a place", () => inApp(async (app) => {
    const [host, ada, bo] = [await app.member(), await app.member(), await app.member()];
    const id = await app.session({ host, startsAt: fromNow(5 * MINUTE) });
    await app.db`update public.sessions set max_participants = 1, waitlist_enabled = true where id = ${id}`;
    expect((await app.as(ada).post(`/members/schedule/${id}`, { intent: "join" })).actionData).toMatchObject({ outcome: "registered", joinLink: `/members/schedule/${id}/join` });
    expect((await app.as(bo).post(`/members/schedule/${id}`, { intent: "join" })).actionData).toMatchObject({ outcome: "waitlisted", joinLink: null });
  }));

  test("a draft or finished session can't be RSVPed to", () => inApp(async (app) => {
    const [host, ada] = [await app.member(), await app.member()];
    const ids = [await app.session({ host, published: false }), await app.session({ host, startsAt: fromNow(-3 * HOUR) })];
    for (const id of ids) {
      expect((await app.as(ada).post(`/members/schedule/${id}`)).status).toBe(404);
      expect(await goingTo(app, id)).toEqual([]);
    }
  }));
});

describe("the Join link", () => {
  test("opens the meeting for people with a place, and sends anyone else to RSVP", () => inApp(async (app) => {
    const [host, going, waiting] = [await app.member(), await app.member(), await app.member()];
    const id = await app.session({ host, startsAt: fromNow(5 * MINUTE), meetingLink: "https://meet.example.org/room" });
    await app.rsvp(going, id);
    await app.rsvp(waiting, id, "waitlisted");
    const join = async (who: Person | null, session = id) => (await app.as(who).get(`/members/schedule/${session}/join`)).location;
    expect([await join(host), await join(going), await join(waiting)]).toEqual(["https://meet.example.org/room", "https://meet.example.org/room", `/members/schedule/${id}`]);
    expect((await app.db`select profile_id from public.session_attendance where session_id = ${id}`).map((row) => row.profile_id)).toEqual([going.id]);
    expect(await join(going, "-".repeat(36))).toBe(`/members/schedule/${"-".repeat(36)}`);
  }));

  test("asks visitors to sign in and come back, and people without a ticket for one", () => inApp(async (app) => {
    const id = await app.session();
    const guest = await app.person();
    expect((await app.visitor.get(`/members/schedule/${id}/join`)).location).toBe(`/sign-in?join=${id}`);
    expect((await app.as(guest).get(`/members/schedule/${id}/join`)).location).toBe("/members-only");
    const halfway = await app.person();
    await app.ticket(halfway, "comp", { registered: false });
    expect((await app.as(halfway).get(`/members/schedule/${id}/join`)).location).toBe("/tickets");
  }));
});

describe("who RSVPed and who came", () => {
  test("only the session's hosts see names and emails or tick people off, admins included", () => inApp(async (app) => {
    const [host, coHost, going, admin] = [await app.member(), await app.member(), await app.member({ first: "Goa" }), await app.admin()];
    const id = await app.session({ host, coHosts: [coHost], startsAt: fromNow(-10 * MINUTE) });
    await app.rsvp(going, id);
    for (const who of [host, coHost]) {
      expect((await app.as(who).get(`/members/schedule/${id}/rsvps`)).json()).toMatchObject({ attendees: [{ id: going.id, name: "Goa Example", attended: false }] });
      expect((await app.as(who).get(`/members/schedule/${id}/rsvps?emails=1`)).json()).toEqual({ emails: [going.email] });
    }
    for (const who of [going, admin]) {
      for (const query of ["", "?emails=1"]) {
        const page = await app.as(who).get(`/members/schedule/${id}/rsvps${query}`);
        expect(page.status).toBe(404);
        expect(page.html).not.toContain(going.email);
      }
      expect((await app.as(who).post(`/members/schedule/${id}/rsvps`, { profileId: going.id, attended: "1" })).status).toBe(400);
    }
    expect((await app.db`select 1 from public.session_attendance where session_id = ${id}`).length).toBe(0);
  }));

  test("a host ticks someone off and unticks them", () => inApp(async (app) => {
    const [host, going] = [await app.member(), await app.member()];
    const id = await app.session({ host, startsAt: fromNow(-10 * MINUTE) });
    await app.rsvp(going, id);
    const came = async () => (await app.as(host).get(`/members/schedule/${id}/rsvps`)).json().attendees[0].attended;
    expect((await app.as(host).post(`/members/schedule/${id}/rsvps`, { profileId: going.id, attended: "1" })).json()).toEqual({ ok: true });
    expect(await came()).toBe(true);
    await app.as(host).post(`/members/schedule/${id}/rsvps`, { profileId: going.id, attended: "0" });
    expect(await came()).toBe(false);
    expect((await app.as(host).post(`/members/schedule/${id}/rsvps`, { profileId: "-".repeat(36), attended: "1" })).status).toBe(400);
  }));
});
