import { afterEach, describe, expect, test, vi } from "vitest";

import { connectTestApp } from "../../test/app";

const { inApp } = connectTestApp();
afterEach(() => vi.unstubAllGlobals());

const address = () => `t-${crypto.randomUUID()}@example.org`;

describe("the mailing list", () => {
  test("adds an address once, whatever its capitals, and takes it off", () => inApp(async (app) => {
    const helper = app.as(await app.helper(["email"]));
    const email = address();
    const add = (fields: Record<string, string>) => helper.post("/admin/mailing-list", { intent: "add", ...fields });
    expect((await add({ email: email.toUpperCase(), name: " Ada   L " })).location).toBe("/admin/mailing-list?done=added");
    expect((await add({ email })).location).toBe("/admin/mailing-list?done=already");
    const found = async () => (await helper.get(`/admin/mailing-list?q=${email}`)).data("routes/admin/mailing-list").contacts;
    const [contact] = await found();
    expect(contact).toMatchObject({ email, name: "Ada L", source: "admin" });

    const wrong = await add({ email: "ada", name: "Ada" });
    expect(wrong.actionData).toEqual({ input: { email: "ada", name: "Ada" }, errors: { email: "Enter an email address such as name@example.com." } });

    await helper.post("/admin/mailing-list", { intent: "remove", contactId: contact.id });
    expect(await found()).toEqual([]);
  }));

  test("a post naming no contact or no action is refused", () => inApp(async (app) => {
    const helper = app.as(await app.helper(["email"]));
    expect((await helper.post("/admin/mailing-list", { intent: "remove", contactId: "x" })).status).toBe(400);
    expect((await helper.post("/admin/mailing-list", { intent: "burn" })).status).toBe(400);
  }));

  test("downloads as a spreadsheet that can't run what someone signed up as", () => inApp(async (app) => {
    const helper = app.as(await app.helper(["email"]));
    const email = address();
    await app.db`insert into public.contacts (email, name, source) values (${email}, '=HYPERLINK("http://x")', 'signup')`;
    const file = await helper.get("/admin/mailing-list.csv");
    expect(file.headers.get("Content-Disposition")).toContain("limicon-mailing-list.csv");
    expect(file.headers.get("Cache-Control")).toBe("no-store");
    const line = file.html.split("\r\n").find((l) => l.startsWith(email))!;
    expect(line).toContain(`,"'=HYPERLINK(""http://x"")",Signed up,`);
  }));
});

describe("starting stopped emails again", () => {
  test("needs a real address, the person's permission and Postmark set up", () => inApp(async (app) => {
    const helper = app.as(await app.helper(["email"]));
    const problem = async (fields: Record<string, string>) => (await helper.post("/admin/users/resubscribe", fields)).actionData.problem;
    expect(await problem({ permission: "yes" })).toBe("That address isn't valid.");
    expect(await problem({ email: address() })).toBe("Resubscribe someone only with their permission.");
    expect(await problem({ email: address(), permission: "yes" })).toContain("Postmark isn't set up here");
  }));

  test("lifts what Postmark lets go, and says what stays stopped", () => inApp(async (app) => {
    const helper = app.as(await app.helper(["email"]));
    const email = address();
    await app.db`insert into public.email_unsubscribes (email, stream, reason) values (${email}, 'newsletters', 'unsubscribe'), (${email}, 'updates', 'spam')`;
    app.env.POSTMARK_SERVER_TOKEN = "test";
    vi.stubGlobal("fetch", async () => new Response("", { status: 500 }));
    const failed = await helper.post("/admin/users/resubscribe", { email, permission: "yes" });
    expect(failed.actionData).toEqual({ ok: false, problem: "Postmark didn't answer. Try again in a minute." });

    vi.stubGlobal("fetch", async () => Response.json({ Suppressions: [{ Status: "Deleted" }] }));
    const lifted = await helper.post("/admin/users/resubscribe", { email: email.toUpperCase(), permission: "yes" });
    expect(lifted.actionData).toEqual({ ok: true, left: [{ stream: "updates", reason: "spam" }] });
    expect(await app.db`select stream from public.email_unsubscribes where email = ${email}`).toEqual([{ stream: "updates" }]);
  }));
});
