import { describe, expect, test } from "vitest";

import { NO_ADDITIONS } from "../../lib/form-builder";
import { connectTestApp, type TestApp } from "../../test/app";
import type { Person } from "../../test/factories";

const { inApp } = connectTestApp();

const PAGE = "/members/stitchfest";
const APPLY = `${PAGE}/apply`;
const APPLICATIONS = "/admin/forms/stitchfest/applications";
const EVENT = "/admin/limicon/stitchfest";

const answers = { title: "River quilt", description: "A quilt about the river.", lookingFor: ["funding", "other"], lookingForOther: "A venue", link: "https://quilt.example.org/" };

const waiting = async (app: TestApp, admin: Person) => (await app.as(admin).get("/admin/forms")).data("routes/admin/layout").toAddress["/admin/forms"];
const newest = async (app: TestApp) => (await app.db`select id from public.stitchfest_applications order by created_at desc, id limit 1`)[0]!.id as string;

describe("applying to Stitchfest", () => {
  test("an application waits for an admin, counted beside Forms, then shows on the page once approved", () => inApp(async (app) => {
    const [clerk, bo, cy] = [await app.helper(["settings"]), await app.member({ first: "Bo", last: "Rider" }), await app.member()];
    const form = await app.as(bo).get(APPLY);
    expect(form.text).toContain("Bo Rider");
    expect(form.text).toContain(bo.email);
    expect(await waiting(app, clerk)).toBe(0);

    expect((await app.as(bo).post(APPLY, answers)).location).toBe(`${PAGE}?sent=1`);
    expect(await waiting(app, clerk)).toBe(1);
    expect((await app.as(bo).get(PAGE)).text).toContain("Waiting for the Organizing Team's approval: “River quilt”");
    expect((await app.as(cy).get(PAGE)).text).not.toContain("River quilt");
    expect((await app.as(clerk).get(APPLICATIONS)).text).toMatch(new RegExp(`River quilt.*Bo Rider.*${bo.email}.*Looking for Funding, A venue`));

    await app.as(clerk).post(APPLICATIONS, { intent: "approve", id: await newest(app) });
    expect(await waiting(app, clerk)).toBe(0);
    const page = await app.as(cy).get(PAGE);
    expect(page.text).toMatch(/River quilt.*Bo Rider.*A quilt about the river\..*Looking for: Funding, A venue/);
    expect(page.html).toContain('href="https://quilt.example.org/"');
    // Members never get each other's email addresses.
    expect(page.html).not.toContain(bo.email);
  }));

  test("a declined application leaves the count and the page, and can be approved later", () => inApp(async (app) => {
    const [clerk, bo] = [await app.helper(["settings"]), await app.member()];
    await app.as(bo).post(APPLY, answers);
    const id = await newest(app);
    const listed = async () => (await app.as(bo).get(PAGE)).data().stitches.length;
    await app.as(clerk).post(APPLICATIONS, { intent: "decline", id });
    expect([await waiting(app, clerk), await listed()]).toEqual([0, 0]);
    await app.as(clerk).post(APPLICATIONS, { intent: "approve", id });
    expect(await listed()).toBe(1);
    await app.as(clerk).post(APPLICATIONS, { intent: "decline", id });
    expect(await listed()).toBe(0);
  }));

  test("shows the member's profile picture when the application has no photo", () => inApp(async (app) => {
    const [clerk, bo] = [await app.helper(["settings"]), await app.member()];
    const [avatar, photo] = [`${crypto.randomUUID()}.jpg`, `${crypto.randomUUID()}.jpg`];
    await app.db`update public.profiles set avatar_key = ${avatar} where id = ${bo.id}`;
    for (const extra of [{ title: "With a photo", photo }, { title: "Without" }]) {
      await app.as(bo).post(APPLY, { ...answers, ...extra });
    }
    for (const { id } of await app.db`select id from public.stitchfest_applications where profile_id = ${bo.id}`) await app.as(clerk).post(APPLICATIONS, { intent: "approve", id });
    const cards = (await app.as(clerk).get(PAGE)).html.split("<li").map((part) => part.split("</li>")[0]!).filter((card) => card.includes("<h3"));
    const pictures = (title: string) => {
      const card = cards.find((c) => c.includes(title))!;
      return [card.includes(photo), card.includes(avatar)];
    };
    expect([pictures("With a photo"), pictures("Without")]).toEqual([[true, false], [false, true]]);
  }));

  test("lists the newest application first, whatever order they were approved in", () => inApp(async (app) => {
    const [clerk, bo] = [await app.helper(["settings"]), await app.member()];
    for (const [title, sent] of [["Newest", "2027-01-03"], ["Oldest", "2027-01-01"], ["Middle", "2027-01-02"]] as const) {
      await app.as(bo).post(APPLY, { ...answers, title });
      const [row] = await app.db`update public.stitchfest_applications set created_at = ${sent} where title = ${title} and profile_id = ${bo.id} returning id`;
      await app.as(clerk).post(APPLICATIONS, { intent: "approve", id: row!.id });
    }
    expect((await app.as(bo).get(PAGE)).data().stitches.map((s: { title: string }) => s.title)).toEqual(["Newest", "Middle", "Oldest"]);
  }));

  test("a missing answer sends nothing and keeps what was typed", () => inApp(async (app) => {
    const bo = await app.member();
    const refused = await app.as(bo).post(APPLY, { title: "River quilt", description: "" });
    expect(refused.status).toBe(400);
    expect(refused.actionData).toMatchObject({ input: { title: "River quilt" }, errors: { description: expect.any(String), lookingFor: expect.any(String) } });
    expect(refused.html).toContain('value="River quilt"');
    expect((await app.as(bo).get(PAGE)).data().waiting).toEqual([]);
  }));

  test("only people who edit forms can approve, and only this event's applications", () => inApp(async (app) => {
    const [clerk, bo, reader] = [await app.helper(["settings"]), await app.member(), await app.helper(["insights"])];
    await app.as(bo).post(APPLY, answers);
    const id = await newest(app);
    for (const who of [bo, reader]) expect((await app.as(who).post(APPLICATIONS, { intent: "approve", id })).status).toBeGreaterThanOrEqual(400);
    expect(await waiting(app, clerk)).toBe(1);
    for (const wrong of [crypto.randomUUID(), "nope"]) expect((await app.as(clerk).post(APPLICATIONS, { intent: "approve", id: wrong })).status).toBe(404);
    const old = await app.newEdition();
    await app.db`update public.stitchfest_applications set edition_id = ${old.id} where id = ${id}`;
    expect((await app.as(clerk).post(APPLICATIONS, { intent: "approve", id })).status).toBe(404);
    expect(await waiting(app, clerk)).toBe(0);
  }));
});

describe("editing Stitchfest", () => {
  test("members see the date, time and description admins set, in their own time zone", () => inApp(async (app) => {
    const [clerk, bo] = [await app.helper(["settings"]), await app.member()];
    expect((await app.as(bo).get(PAGE)).text).toContain("The date and time are still to come.");
    const description = JSON.stringify({ type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "Bring your threads." }] }] });
    const saved = await app.as(clerk).post(EVENT, { date: "2027-03-20", startTime: "13:00", endTime: "15:00", timeZone: "America/Toronto", description });
    expect(saved.location).toBe(`${EVENT}?saved=1`);
    await app.db`update public.profiles set time_zone = 'America/Vancouver' where id = ${bo.id}`;
    const page = await app.as(bo).get(PAGE);
    expect(page.text).toMatch(/Saturday, March 20.*10:00 AM.*12:00 PM PDT/);
    expect(page.text).toContain("Bring your threads.");
    expect((await app.as(clerk).get(EVENT)).data().event.input).toEqual({ date: "2027-03-20", startTime: "13:00", endTime: "15:00", timeZone: "America/Toronto" });
  }));

  test("it's a tab of each Limicon event, to add it and then to edit it", () => inApp(async (app) => {
    const clerk = await app.helper(["settings"]);
    const { year } = (await app.as(clerk).get("/admin/limicon/tickets")).data("routes/admin/limicon-tickets");
    const page = async (path: string) => (await app.as(clerk).get(path)).text;
    expect((await app.as(clerk).get("/admin/limicon/event")).html).toContain(`href="${EVENT}"`);
    expect(await page(EVENT)).toContain("The date, time and description at the top");
    expect(await page(EVENT)).not.toContain("Edit Stitchfest");

    // Next year's can be set up before it's live, without changing this year's.
    const next = `/admin/limicon/${year + 1}`;
    await app.as(clerk).post("/admin/limicon/new", { intent: "event", name: "Next One", startDate: `${year + 1}-03-07`, startTime: "10:00", startTimeZone: "UTC", endDate: `${year + 1}-04-03`, endTime: "10:00", endTimeZone: "UTC" });
    const saved = await app.as(clerk).post(`${next}/stitchfest`, { date: `${year + 1}-03-20`, startTime: "13:00", timeZone: "UTC" });
    expect(saved.location).toBe(`${next}/stitchfest?saved=1`);
    expect(await page(`${next}/stitchfest`)).toContain("Edit Stitchfest");
    expect(await page(EVENT)).not.toContain("Edit Stitchfest");
  }));

  test("only people who edit forms get Edit, or can save", () => inApp(async (app) => {
    const [clerk, bo] = [await app.helper(["settings"]), await app.member()];
    expect((await app.as(clerk).get(PAGE)).html).toContain(`href="${EVENT}"`);
    expect((await app.as(bo).get(PAGE)).html).not.toContain(`href="${EVENT}"`);
    expect((await app.as(bo).post(EVENT, { date: "2027-03-20", startTime: "13:00", timeZone: "UTC" })).status).toBeGreaterThanOrEqual(400);
  }));

  test("the form is listed under Forms, and hiding it stops applications but keeps the page", () => inApp(async (app) => {
    const [clerk, bo] = [await app.helper(["settings"]), await app.member()];
    expect((await app.as(clerk).get("/admin/forms")).text).toContain("Stitchfest Application");
    expect((await app.as(clerk).get("/admin/forms/stitchfest/preview")).text).toContain("Stitch Title");
    expect((await app.as(bo).get(PAGE)).text).toContain("Submit my application");

    await app.as(clerk).post("/admin/forms/stitchfest", { title: "Name your stitch", additions: JSON.stringify(NO_ADDITIONS), shown: true });
    expect((await app.as(bo).get(APPLY)).text).toContain("Name your stitch");
    await app.as(clerk).post("/admin/forms/stitchfest", { additions: JSON.stringify(NO_ADDITIONS) });
    const page = await app.as(bo).get(PAGE);
    expect([page.status, page.text.includes("Submit my application")]).toEqual([200, false]);
    expect((await app.as(bo).post(APPLY, answers)).location).toBe("/members?closed=stitchfest");
  }));
});
