import { afterEach, describe, expect, test, vi } from "vitest";

import { connectTestApp, type TestApp } from "../../test/app";
import type { Person } from "../../test/factories";

const { inApp } = connectTestApp();
afterEach(() => vi.unstubAllGlobals());

const PAGE = "/members/settings";
const profile = async (app: TestApp, who: Person) => (await app.db`select * from public.profiles where id = ${who.id}`)[0]!;

describe("saving settings", () => {
  test("keeps each choice, turns off what isn't ticked, and changes only one's own", () => inApp(async (app) => {
    const [ada, grace] = [await app.member(), await app.member()];
    const before = await profile(app, grace);
    const page = await app.as(ada).post(PAGE, {
      id: grace.id, showEmail: true, allowMessages: true, aiIntegration: "private", emailNotifications: true, emailNotify: ["reply", "mention", "spam"], timeZone: "Asia/Tokyo",
    });
    expect(page.actionData).toEqual({ saved: true, problem: undefined });
    expect(page.text).toContain("Saved.");
    expect(await profile(app, ada)).toMatchObject({
      show_email: true, allow_messages: true, show_rsvps: false, show_activity: false, show_in_directory: false,
      ai_integration: "private", email_notifications: true, email_notify: ["mention", "reply"], time_zone: "Asia/Tokyo",
    });
    expect(await profile(app, grace)).toEqual(before);
  }));

  test("turning email off keeps which ones they'd chosen, for when they turn it back on", () => inApp(async (app) => {
    const ada = await app.member();
    await app.as(ada).post(PAGE, { emailNotifications: true, emailNotify: ["comment"] });
    await app.as(ada).post(PAGE, {});
    expect(await profile(app, ada)).toMatchObject({ email_notifications: false, email_notify: ["comment"] });
  }));

  test("the phone has choices of its own, which a page that didn't show them leaves alone", () => inApp(async (app) => {
    const ada = await app.member();
    expect((await app.as(ada).get(PAGE)).text).not.toContain("Notifications on this device");
    app.env.PUSH_KEY = "test";
    await app.as(ada).post(PAGE, { emailNotify: ["reply"], phoneNotifyShown: "1", phoneNotify: ["mention", "spam"] });
    expect(await profile(app, ada)).toMatchObject({ email_notifications: true, email_notify: ["reply"], phone_notify: ["mention"] });
    await app.as(ada).post(PAGE, {});
    expect((await profile(app, ada)).phone_notify).toEqual(["mention"]);
    await app.as(ada).post(PAGE, { phoneNotifyShown: "1" });
    expect((await profile(app, ada)).phone_notify).toEqual([]);
  }));

  test("a form without an AI level leaves the one they chose", () => inApp(async (app) => {
    const ada = await app.member();
    await app.as(ada).post(PAGE, { aiIntegration: "none" });
    for (const fields of [{}, { aiIntegration: "everything" }] as Record<string, string>[]) {
      await app.as(ada).post(PAGE, fields);
      expect((await profile(app, ada)).ai_integration).toBe("none");
    }
  }));

  test("an unknown time zone leaves the saved one, and Automatic clears it", () => inApp(async (app) => {
    const ada = await app.member();
    const after = async (fields: Record<string, string>) => {
      await app.as(ada).post(PAGE, fields);
      return (await profile(app, ada)).time_zone;
    };
    expect(await after({ timeZone: "Europe/London" })).toBe("Europe/London");
    expect(await after({ timeZone: "Mars/Olympus" })).toBe("Europe/London");
    expect(await after({})).toBe("Europe/London");
    expect(await after({ timeZone: "" })).toBeNull();
  }));
});

describe("deactivating one's account", () => {
  test("closes it, signs out every device, and the Members area shuts", () => inApp(async (app) => {
    const ada = await app.member();
    const page = await app.as(ada).post(PAGE, { intent: "deactivate" });
    expect(page.location).toBe("/sign-in?deactivated");
    expect(app.auth.signOut).toHaveBeenCalledWith({ scope: "global" });
    expect(await profile(app, ada)).toMatchObject({ deactivated_at: expect.any(Date), deactivated_by: ada.id });
    expect((await app.as(ada).get(PAGE)).status).toBe(302);
  }));

  test("still closes it when signing out fails", () => inApp(async (app) => {
    const ada = await app.member();
    app.auth.signOut.mockResolvedValueOnce({ error: new Error("offline") } as never);
    expect(app.logged).toEqual([]);
    expect((await app.as(ada).post(PAGE, { intent: "deactivate" })).location).toBe("/sign-in?deactivated");
    expect((await profile(app, ada)).deactivated_at).not.toBeNull();
    expect(app.logged.map(([first]) => first)).toContain("Signing out a deactivated account failed");
  }));
});

describe("emails that stopped", () => {
  const stop = (app: TestApp, who: Person, stream: string, reason: string) =>
    app.db`insert into public.email_unsubscribes (email, stream, reason) values (${who.email}, ${stream}, ${reason})`;
  const stopped = async (app: TestApp, who: Person) => (await app.db`select stream from public.email_unsubscribes where email = ${who.email}`).map((row) => row.stream);

  /** Stands in for Postmark, which lifts a stop unless `ok` is false. */
  function fakePostmark(ok = true) {
    const asked: string[] = [];
    vi.stubGlobal("fetch", async (url: unknown, init: RequestInit) => {
      expect(String(url)).toContain("api.postmarkapp.com/message-streams/");
      asked.push(JSON.parse(String(init.body)).Suppressions[0].EmailAddress);
      return ok ? Response.json({ Suppressions: [{ Status: "Deleted" }] }) : Response.json({ ErrorCode: 500, Message: "Down" }, { status: 500 });
    });
    return asked;
  }

  test("a member who unsubscribed starts them again, for their own address only", () => inApp(async (app) => {
    const [ada, grace] = [await app.member(), await app.member()];
    for (const who of [ada, grace]) await stop(app, who, "updates", "unsubscribe");
    await app.db`update public.profiles set email_notify = '{}' where id = ${ada.id}`;
    expect((await app.as(ada).get(PAGE)).text).toContain("New posts in Announcements: unsubscribed");

    app.env.POSTMARK_SERVER_TOKEN = "test-token";
    const asked = fakePostmark();
    const page = await app.as(ada).post(PAGE, { intent: "resubscribe", email: grace.email });
    expect(page.text).toContain("✓ You're resubscribed.");
    expect(asked).toEqual([ada.email]);
    expect(await stopped(app, ada)).toEqual([]);
    expect(await stopped(app, grace)).toEqual(["updates"]);
    expect((await profile(app, ada)).email_notify).toEqual(["update_post"]);
  }));

  test("one marked as spam can't be started again", () => inApp(async (app) => {
    const ada = await app.member();
    await stop(app, ada, "newsletters", "spam");
    const { text } = await app.as(ada).get(PAGE);
    expect(text).toContain("You marked one of our emails as spam");
    expect(text).not.toContain("Resubscribe me");
    app.env.POSTMARK_SERVER_TOKEN = "test-token";
    const asked = fakePostmark();
    expect((await app.as(ada).post(PAGE, { intent: "resubscribe" })).actionData).toMatchObject({ resubscribed: true, left: 1 });
    expect(asked).toEqual([]);
    expect(await stopped(app, ada)).toEqual(["newsletters"]);
  }));

  test("says so when the email service isn't set up or doesn't answer, and changes nothing", () => inApp(async (app) => {
    const ada = await app.member();
    await stop(app, ada, "updates", "unsubscribe");
    fakePostmark(false);
    const unset = await app.as(ada).post(PAGE, { intent: "resubscribe" });
    expect(unset.status).toBe(503);
    expect(unset.text).toContain("Resubscribing isn't working right now.");
    app.env.POSTMARK_SERVER_TOKEN = "test-token";
    const down = await app.as(ada).post(PAGE, { intent: "resubscribe" });
    expect(down.status).toBe(502);
    expect(down.text).toContain("Please try again in a minute.");
    expect(await stopped(app, ada)).toEqual(["updates"]);
  }));
});
