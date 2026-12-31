import { afterEach, describe, expect, test, vi } from "vitest";

import { plainToRichText } from "../../lib/rich-text";
import { connectTestApp, type TestApp } from "../../test/app";

const { inApp } = connectTestApp();

/** An email as the editor posts it. */
const words = (text: string) => JSON.stringify(plainToRichText(text));

type Sent = { To: string; Subject: string; TextBody: string; MessageStream: string; TrackOpens: boolean };

/** Turns sending on, with Postmark refusing the addresses in `refuse`, or answering `status` to everything. */
function postmark(app: TestApp, { status = 200, refuse = [] as string[] } = {}) {
  app.env.POSTMARK_SERVER_TOKEN = "test";
  const sent: Sent[] = [];
  vi.stubGlobal("fetch", async (_url: string, init: RequestInit) => {
    const batch = JSON.parse(String(init.body)) as Sent[];
    sent.push(...batch);
    return Response.json(batch.map((m) => (refuse.includes(m.To) ? { ErrorCode: 406, Message: "Inactive" } : { ErrorCode: 0, MessageID: crypto.randomUUID() })), { status });
  });
  return sent;
}
afterEach(() => vi.unstubAllGlobals());

const campaign = (fields = {}) => ({ intent: "send", campaignId: crypto.randomUUID(), audience: "ticket_holders", subject: "News", body: words("Dear {first name}"), ...fields });

describe("sending a campaign", () => {
  test("goes once to each person in the group, by first name, however often the page is posted", () => inApp(async (app) => {
    const [helper, ada, bo] = [await app.helper(["email"]), await app.member({ first: "Ada" }), await app.member({ first: "Bo" })];
    await app.db`update public.profiles set deactivated_at = now() where id = ${bo.id}`;
    const sent = postmark(app);
    const fields = campaign();
    const done = await app.as(helper).post("/admin/campaigns", fields);
    expect(done.location).toBe(`/admin/campaigns?sent=${fields.campaignId}#sent`);
    await app.as(helper).post("/admin/campaigns", fields);

    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ To: ada.email, Subject: "News", MessageStream: "newsletters", TrackOpens: true });
    expect(sent[0]!.TextBody).toContain("Dear Ada");
    const page = await app.as(helper).get(`/admin/campaigns/${fields.campaignId}`);
    expect(page.data("routes/admin/campaign").stats).toMatchObject({ sent: 1, failed: 0 });
    // Its tracking is totals only.
    expect(page.html).not.toContain(ada.email);
  }));

  test("only a post that says send reaches the group", () => inApp(async (app) => {
    const helper = await app.helper(["email"]);
    await app.member();
    const sent = postmark(app);
    for (const intent of [null, "", "save"]) {
      expect((await app.as(helper).post("/admin/campaigns", campaign({ intent }))).status).toBe(400);
    }
    expect((await app.as(helper).post("/admin/campaigns", campaign({ campaignId: "1" }))).status).toBe(400);
    expect(sent).toEqual([]);
  }));

  test("a test goes to the sender alone, marked as one, and isn't kept", () => inApp(async (app) => {
    const helper = await app.helper(["email"], { first: "Hal" });
    await app.member();
    const sent = postmark(app);
    const fields = campaign({ intent: "test" });
    expect((await app.as(helper).post("/admin/campaigns", fields)).actionData).toEqual({ errors: {}, tested: helper.email });
    expect(sent.map((m) => [m.To, m.Subject])).toEqual([[helper.email, "[Test] News"]]);
    expect(sent[0]!.TextBody).toContain("Dear Hal");
    expect((await app.as(helper).get(`/admin/campaigns/${fields.campaignId}`)).status).toBe(404);

    postmark(app, { refuse: [helper.email] });
    const refused = await app.as(helper).post("/admin/campaigns", fields);
    expect(refused.actionData.errors.send).toBe("Postmark didn't send the test: Inactive");
  }));

  test("keeps a campaign some addresses refused, and forgets one nobody got, so it can be sent again", () => inApp(async (app) => {
    const [helper, ada] = [await app.helper(["email"]), await app.member()];
    const bo = await app.member();
    const fields = campaign();
    postmark(app, { status: 500 });
    const failed = await app.as(helper).post("/admin/campaigns", fields);
    expect(failed.status).toBe(502);
    expect(failed.actionData.errors.send).toContain("nothing was sent");

    postmark(app, { refuse: [bo.email] });
    expect((await app.as(helper).post("/admin/campaigns", fields)).location).toContain(fields.campaignId);
    const rows = await app.db`select email, error from public.email_sends where campaign_id = ${fields.campaignId}`;
    expect(new Map(rows.map((r) => [r.email, r.error]))).toEqual(new Map([[ada.email, null], [bo.email, "Inactive"]]));
  }));

  test("needs a group with someone in it, a subject, an email, and Postmark set up", () => inApp(async (app) => {
    const helper = await app.helper(["email"]);
    const problems = async (fields: object) => (await app.as(helper).post("/admin/campaigns", campaign(fields))).actionData.errors;
    expect(await problems({ audience: "everyone", subject: " ", body: "" })).toEqual({
      audience: "Choose who the email goes to.", subject: "Give the email a subject.", body: "Write the email first.",
    });
    expect(await problems({})).toEqual({ send: expect.stringContaining("nothing was sent") });
    const sent = postmark(app);
    expect(await problems({})).toEqual({ audience: expect.stringContaining("Nobody is in that group") });
    expect(sent).toEqual([]);
  }));
});

test("campaign templates are updated by whoever made them or an admin, and deleted only by admins", () => inApp(async (app) => {
  const [author, other, admin] = [await app.helper(["email"]), await app.helper(["email"]), await app.admin()];
  const name = `Newsletter ${crypto.randomUUID().slice(0, 8)}`;
  const post = (who: typeof author, fields: Record<string, string>) => app.as(who).post("/admin/campaigns/templates", { subject: "News", body: words("Hello"), ...fields });
  const { id } = (await post(author, { intent: "save", name })).actionData;
  expect((await post(other, { intent: "save", name: name.toLowerCase() })).actionData).toEqual({ ok: false, problem: `There's already a template called “${name.toLowerCase()}”. Choose another title.` });
  expect((await post(author, { intent: "save", name: "" })).actionData).toMatchObject({ ok: false, problem: "Give the template a title." });
  expect((await post(author, { intent: "save", name: "Empty", body: "" })).actionData).toMatchObject({ ok: false });

  const template = async (who: typeof author) => (await app.as(who).get("/admin/campaigns")).data("routes/admin/campaigns").templates.find((t: { id: string }) => t.id === id);
  expect((await post(other, { intent: "update", id, subject: "Theirs" })).actionData.ok).toBe(false);
  expect(await template(other)).toMatchObject({ subject: "News", canUpdate: false });
  expect((await post(admin, { intent: "update", id, subject: "Ours" })).actionData).toEqual({ ok: true, intent: "update", id });
  expect(await template(author)).toMatchObject({ subject: "Ours", canUpdate: true });

  expect((await post(author, { intent: "delete", id })).status).toBe(403);
  expect((await post(admin, { intent: "delete", id })).actionData).toEqual({ ok: true, intent: "delete", id: "" });
  expect((await post(admin, { intent: "delete", id })).actionData.ok).toBe(false);
  expect(await template(author)).toBeUndefined();
  expect((await post(admin, { intent: "burn" })).status).toBe(400);
}));

describe("an automated email's wording", () => {
  const path = "/admin/automations/host_reminder";

  test("is saved with who changed it, and put back as it was built", () => inApp(async (app) => {
    const helper = await app.helper(["email"], { first: "Hal" });
    const built = (await app.as(helper).get(path)).data("routes/admin/automation-edit").text.subject;
    expect((await app.as(helper).post(path, { subject: "Tomorrow: {session title}", body: words("Hi {first name}") })).location).toBe("/admin/automations?saved=host_reminder");
    expect((await app.as(helper).get(path)).data("routes/admin/automation-edit").text).toMatchObject({ subject: "Tomorrow: {session title}", edited: true, updatedBy: "Hal Example" });
    await app.as(helper).post(path, { intent: "reset" });
    expect((await app.as(helper).get(path)).data("routes/admin/automation-edit").text).toMatchObject({ subject: built, edited: false });
  }));

  test("is on its category's tab, where saving comes back to", () => inApp(async (app) => {
    const helper = await app.helper(["email"]);
    const tab = async (query: string) => {
      const { category, automations } = (await app.as(helper).get(`/admin/automations${query}`)).data("routes/admin/automations");
      return [category, automations.map((a: { key: string }) => a.key)];
    };
    const tickets = ["Tickets", ["ticket_confirmation", "comp_ticket", "ticket_unconnected", "registration_unfinished", "profile_unfinished", "event_reminder"]];
    const hosts = ["Hosts", ["host_reminder", "host_follow_up"]];
    expect(await tab("")).toEqual(tickets);
    expect(await tab("?tab=nope")).toEqual(tickets);
    expect(await tab("?tab=hosts")).toEqual(hosts);
    expect((await tab("?tab=organizing-team"))[0]).toBe("Organizing Team");
    expect(await tab("?saved=host_reminder")).toEqual(hosts);
  }));

  test("can't be empty or use a field this email doesn't fill in", () => inApp(async (app) => {
    const helper = await app.helper(["email"]);
    const errors = async (subject: string, body: string) => (await app.as(helper).post(path, { subject, body: words(body) })).actionData.errors;
    expect(await errors("", " ")).toEqual({ subject: "Give the email a subject.", body: "Write the email." });
    expect(await errors("Hi {year}", "{count} and {form link}")).toEqual({
      subject: "{year} isn't a field this email fills in. Use one from the list, or take the braces off.",
      body: "{count}, {form link} aren't fields this email fills in. Use one from the list, or take the braces off.",
    });
    expect(await errors("x".repeat(201), "Hi")).toEqual({ subject: "Keep the subject to 200 characters." });
    for (const missing of ["/admin/automations/nope", "/admin/automations/nope/tracking"]) expect((await app.as(helper).get(missing)).status).toBe(404);
    expect((await app.as(helper).post("/admin/automations/nope", { intent: "reset" })).status).toBe(404);
  }));

  test("its tracking says whether each email arrived, and opens only as totals", () => inApp(async (app) => {
    const helper = await app.helper(["email"]);
    const address = `t-${crypto.randomUUID()}@example.org`;
    const [send] = await app.db<{ id: string }[]>`
      insert into public.email_sends (message_id, automation, email, sent_at) values (${crypto.randomUUID()}, 'host_reminder', ${address}, now() + interval '1 day') returning id`;
    await app.db`insert into public.email_events (send_id, kind, at) values (${send!.id}, 'delivery', now()), (${send!.id}, 'open', now())`;
    const { recent, stats } = (await app.as(helper).get(`${path}/tracking`)).data("routes/admin/automation-tracking");
    expect(recent.find((r: { email: string }) => r.email === address)).toEqual({ email: address, sentAt: expect.any(Date), error: null, delivered: true, bounced: false });
    expect(stats.opened).toBeGreaterThanOrEqual(1);
  }));
});

test("Emails opens the first tab the viewer's role has", () => inApp(async (app) => {
  const [inbox, sender] = [await app.helper(["inbox"]), await app.helper(["email"])];
  expect((await app.as(inbox).get("/admin/emails")).location).toBe("/admin/inbox");
  expect((await app.as(sender).get("/admin/emails")).location).toBe("/admin/campaigns");
}));
