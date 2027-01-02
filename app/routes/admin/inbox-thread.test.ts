import { afterEach, describe, expect, test, vi } from "vitest";

import { createComposedThread, createContactThread, recordForward } from "../../lib/inbox.server";
import { plainToRichText } from "../../lib/rich-text";
import { connectTestApp, type TestApp } from "../../test/app";
import type { Person } from "../../test/factories";

const { inApp } = connectTestApp();

/** A message as the editor posts it. */
const words = (text: string) => JSON.stringify(plainToRichText(text));

/** An email from the contact form, owned by `owner` or nobody. */
async function email(app: TestApp, owner: Person | null = null) {
  const { id, replyToken } = await createContactThread(app.db, { name: "Vera", email: "vera@example.org", subject: "tech", message: "The page is blank" }, null);
  await app.db`update public.inbox_threads set assigned_to = ${owner?.id ?? null}, read_at = null where id = ${id}`;
  return { id, replyToken, path: `/admin/inbox/${id}` };
}

async function adminOnly(app: TestApp, from: Person) {
  const { id } = await createComposedThread(app.db, from.id, { to: "bank@example.org", subject: "Budget", topic: "admin", body: "Private numbers", bodyRich: null });
  return { id, path: `/admin/inbox/${id}` };
}

const row = async (app: TestApp, id: string) => (await app.db`select * from public.inbox_threads where id = ${id}`)[0]!;
const messages = (app: TestApp, id: string) => app.db`select direction, to_email, body, sent_by from public.inbox_messages where thread_id = ${id} order by direction, id`;
const forwards = (app: TestApp, id: string) => app.db`select id, to_profile, to_email, note, seen_at, taken_back_at from public.inbox_forwards where thread_id = ${id}`;

/** Turns sending on, with Postmark answering `status`, and collects what it's sent. */
function postmark(app: TestApp, status = 200) {
  app.env.POSTMARK_SERVER_TOKEN = "test";
  app.env.POSTMARK_INBOUND_ADDRESS = "abc@inbound.example.org";
  const sent: { To: string; ReplyTo?: string; Subject: string; TextBody: string; HtmlBody?: string }[] = [];
  vi.stubGlobal("fetch", async (_url: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body));
    sent.push(...(Array.isArray(body) ? body : [body]));
    return Response.json(Array.isArray(body) ? body.map(() => ({ ErrorCode: 0, Message: "OK" })) : { MessageID: "m" }, { status });
  });
  return sent;
}
afterEach(() => vi.unstubAllGlobals());

describe("opening an email", () => {
  test("reads it for its owner only, and never takes it", () => inApp(async (app) => {
    const [owner, other] = [await app.helper(["inbox"], { first: "Olive" }), await app.helper(["inbox"])];
    const { id, path } = await email(app, owner);
    expect((await app.as(other).get(path)).text).toContain("Olive Example hasn't opened the latest message yet");
    expect(await row(app, id)).toMatchObject({ assigned_to: owner.id, read_at: null });
    expect((await app.as(owner).get(path)).text).toContain("Read by Olive Example, not replied to yet");
    expect(await row(app, id)).toMatchObject({ read_by: owner.id });

    const loose = await email(app);
    await app.as(other).get(loose.path);
    expect(await row(app, loose.id)).toMatchObject({ assigned_to: null, read_at: null });
  }));

  test("the address its replies come back to stays on the server", () => inApp(async (app) => {
    const helper = await app.helper(["inbox"]);
    const { path, replyToken } = await email(app);
    const page = await app.as(helper).get(path);
    expect(page.status).toBe(200);
    expect(page.html).not.toContain(replyToken);
  }));

  test("one that isn't there says so", () => inApp(async (app) => {
    const helper = await app.helper(["inbox"]);
    for (const id of ["nope", crypto.randomUUID()]) {
      expect((await app.as(helper).get(`/admin/inbox/${id}`)).status).toBe(404);
      expect((await app.as(helper).post(`/admin/inbox/${id}`, { intent: "star" })).status).toBe(404);
    }
  }));
});

describe("an email under Admin", () => {
  test("opens for any admin, and is a missing page to anyone else, whatever was once shared with them", () => inApp(async (app) => {
    const [admin, colleague, former] = [await app.admin(), await app.admin(), await app.helper(["inbox"])];
    const { id, path } = await adminOnly(app, admin);
    await recordForward(app.db, id, admin.id, { profileId: former.id }, "");
    await app.db`update public.inbox_threads set assigned_to = ${former.id}, read_at = null, read_by = null, replied_at = null where id = ${id}`;

    expect((await app.as(colleague).get(path)).text).toContain("Private numbers");
    const refused = await app.as(former).get(path);
    expect(refused.status).toBe(404);
    expect(refused.html).not.toContain("Private numbers");
    // It still needs an admin's attention, and the forward can still be taken back.
    expect(await row(app, id)).toMatchObject({ read_at: null, read_by: null });
    expect((await forwards(app, id))[0]).toMatchObject({ seen_at: null });
  }));

  test("refuses every action from someone who isn't an admin", () => inApp(async (app) => {
    const [admin, helper] = [await app.admin(), await app.helper(["inbox"])];
    const sent = postmark(app);
    const { id, path } = await adminOnly(app, admin);
    const before = await row(app, id);
    const fields = { body: words("Hi"), toEmail: "spy@example.org", to: helper.id, on: 1 };
    for (const intent of ["reply-send", "reply-draft", "reply-discard", "forward", "take-back", "claim", "reassign", "unread", "star", "delete", "restore"]) {
      expect([intent, (await app.as(helper).post(path, { intent, ...fields })).status]).toEqual([intent, 404]);
    }
    expect(sent).toEqual([]);
    expect(await row(app, id)).toEqual(before);
    expect(await forwards(app, id)).toHaveLength(0);
  }));

  test("is only offered to admins, and can't be handed or forwarded to anyone else in the app", () => inApp(async (app) => {
    const [admin, colleague, helper] = [await app.admin(), await app.admin(), await app.helper(["inbox"])];
    const { id, path } = await adminOnly(app, admin);
    const offered = (await app.as(admin).get(path)).data("routes/admin/inbox-thread").admins.map((a: { id: string }) => a.id);
    expect([offered.includes(colleague.id), offered.includes(helper.id)]).toEqual([true, false]);

    expect((await app.as(admin).post(path, { intent: "forward", toAdmin: helper.id })).actionData).toEqual({ forwardError: "Choose an admin from the list." });
    expect((await app.as(admin).post(path, { intent: "reassign", to: helper.id })).actionData).toEqual({ problem: "Choose an admin to hand it to." });
    expect(await row(app, id)).toMatchObject({ assigned_to: admin.id });
    expect((await app.as(admin).post(path, { intent: "reassign", to: colleague.id })).location).toBe("/admin/inbox");
    expect(await row(app, id)).toMatchObject({ assigned_to: colleague.id });
  }));
});

describe("replying", () => {
  test("sends the reply with the message quoted, answers coming back to this email, and takes one nobody owned", () => inApp(async (app) => {
    const helper = await app.helper(["inbox"]);
    const sent = postmark(app);
    const { id, path, replyToken } = await email(app);
    await app.as(helper).post(path, { intent: "reply-draft", body: words("Try") });
    const done = await app.as(helper).post(path, { intent: "reply-send", body: words("Try again") });
    expect(done.location).toBe(`${path}?done=sent`);

    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ To: "vera@example.org", Subject: "Re: Contact Form: Tech & Accessibility", ReplyTo: expect.stringContaining(replyToken) });
    expect(sent[0]!.TextBody).toMatch(/^Try again\n\n[\s\S]*> The page is blank/);
    expect(sent[0]!.HtmlBody).toContain("The page is blank");
    expect(await row(app, id)).toMatchObject({ assigned_to: helper.id, replied_by: helper.id });
    // The reply is kept without the quote, and its draft is gone.
    expect(await messages(app, id)).toEqual([
      expect.objectContaining({ direction: "in" }),
      { direction: "out", to_email: "vera@example.org", body: "Try again", sent_by: helper.id },
    ]);
    expect((await app.as(helper).get(path)).data("routes/admin/inbox-thread").hasDraft).toBe(false);
  }));

  test("one that doesn't send keeps what was written and records nothing", () => inApp(async (app) => {
    const helper = await app.helper(["inbox"]);
    const { id, path } = await email(app);
    const send = (body: string) => app.as(helper).post(path, { intent: "reply-send", body: words(body) });

    const unset = await send("Hello Vera");
    expect(unset.status).toBe(503);
    expect(unset.actionData).toMatchObject({ replyError: expect.stringContaining("isn't set up yet"), replyBody: plainToRichText("Hello Vera") });
    expect((await send("  ")).actionData).toMatchObject({ replyError: "Write a reply." });

    postmark(app, 500);
    expect(app.logged).toEqual([]);
    const failed = await send("Hello Vera");
    expect(failed.status).toBe(502);
    expect(failed.actionData).toMatchObject({ replyError: expect.stringContaining("didn't send"), replyBody: plainToRichText("Hello Vera") });
    expect(await messages(app, id)).toHaveLength(1);
    expect(await row(app, id)).toMatchObject({ assigned_to: null, replied_at: null });
  }));

  test("a saved draft waits for whoever wrote it, and nobody else sees it", () => inApp(async (app) => {
    const [writer, other] = [await app.helper(["inbox"]), await app.helper(["inbox"])];
    const { path } = await email(app);
    expect((await app.as(writer).post(path, { intent: "reply-draft", body: words("Not sure yet") })).location).toBe(`${path}?done=draft`);
    expect((await app.as(writer).get(path)).data("routes/admin/inbox-thread")).toMatchObject({ hasDraft: true, replyStart: plainToRichText("Not sure yet") });
    const theirs = await app.as(other).get(path);
    expect(theirs.data("routes/admin/inbox-thread").hasDraft).toBe(false);
    expect(theirs.html).not.toContain("Not sure yet");

    // Someone else discarding theirs leaves it.
    await app.as(other).post(path, { intent: "reply-discard" });
    expect((await app.as(writer).get(path)).data("routes/admin/inbox-thread").hasDraft).toBe(true);
    await app.as(writer).post(path, { intent: "reply-discard" });
    expect((await app.as(writer).get(path)).data("routes/admin/inbox-thread").hasDraft).toBe(false);
  }));

  test("a reply to a group goes to each person in it now, and to nobody once it's deleted", () => inApp(async (app) => {
    const helper = await app.helper(["inbox"]);
    const sent = postmark(app);
    const name = `Crew ${crypto.randomUUID().slice(0, 8)}`;
    const [group] = await app.db<{ id: string }[]>`insert into public.inbox_groups (name) values (${name}) returning id`;
    await app.db`insert into public.inbox_group_people (group_id, email) values (${group!.id}, 'ann@example.org'), (${group!.id}, 'ben@example.org')`;
    const { id } = await createComposedThread(app.db, helper.id, { to: name, subject: "Hi", topic: "other", body: "Hi all", bodyRich: null }, { id: group!.id, name });

    await app.as(helper).post(`/admin/inbox/${id}`, { intent: "reply-send", body: words("One more thing") });
    expect(sent.map((m) => m.To).sort()).toEqual(["ann@example.org", "ben@example.org"]);

    await app.db`update public.inbox_groups set deleted_at = now() where id = ${group!.id}`;
    const late = await app.as(helper).post(`/admin/inbox/${id}`, { intent: "reply-send", body: words("And another") });
    expect(late.actionData).toMatchObject({ replyError: `Nobody is in ${name} now, so there's no one to send this to.` });
    expect(sent).toHaveLength(2);
  }));
});

describe("forwarding", () => {
  test("to an admin can be taken back, by whoever sent it, until they open it", () => inApp(async (app) => {
    const [from, to] = [await app.helper(["inbox"]), await app.helper(["inbox"])];
    const { id, path } = await email(app, from);
    const forward = () => app.as(from).post(path, { intent: "forward", toAdmin: to.id, note: "Yours?" });
    expect((await forward()).location).toBe(`${path}?done=forwarded`);
    const [first] = await forwards(app, id);
    expect(first).toMatchObject({ to_profile: to.id, note: "Yours?", seen_at: null });

    const takeBack = (who: Person, forwardId: string) => app.as(who).post(path, { intent: "take-back", forwardId });
    expect((await takeBack(to, first!.id)).location).toBe(`${path}?done=too-late`);
    expect((await forwards(app, id))[0]).toMatchObject({ taken_back_at: null });
    expect((await takeBack(from, first!.id)).location).toBe(`${path}?done=taken-back`);

    await forward();
    await app.as(to).get(path);
    const again = (await forwards(app, id)).find((f) => !f.taken_back_at)!;
    expect(again.seen_at).toEqual(expect.any(Date));
    expect((await takeBack(from, again.id)).location).toBe(`${path}?done=too-late`);
    expect((await takeBack(from, "3")).status).toBe(400);
  }));

  test("to an address sends the whole conversation, with replies going to team@ and not into this email", () => inApp(async (app) => {
    const helper = await app.helper(["inbox"]);
    const sent = postmark(app);
    const { id, path, replyToken } = await email(app);
    await app.as(helper).post(path, { intent: "forward", toEmail: "Expert@Example.org", note: "Any idea?" });
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ To: "expert@example.org", Subject: "Fwd: Contact Form: Tech & Accessibility" });
    expect(sent[0]!.TextBody).toMatch(/^Any idea\?[\s\S]*The page is blank/);
    expect(JSON.stringify(sent[0])).not.toContain(replyToken);
    expect(await forwards(app, id)).toEqual([expect.objectContaining({ to_email: "expert@example.org", seen_at: expect.any(Date) })]);
    // Forwarding isn't answering.
    expect(await row(app, id)).toMatchObject({ assigned_to: null, replied_at: null });
  }));

  test("needs one person who isn't the sender, and isn't recorded when it doesn't send", () => inApp(async (app) => {
    const [helper, member] = [await app.helper(["inbox"]), await app.member()];
    const { id, path } = await email(app);
    const problem = async (fields: Record<string, string>) => (await app.as(helper).post(path, { intent: "forward", ...fields })).actionData.forwardError;
    expect(await problem({ toAdmin: helper.id })).toBe("Choose someone other than yourself.");
    expect(await problem({ toAdmin: member.id })).toBe("Choose an admin from the list.");
    expect(await problem({})).toBe("Choose an admin or enter an email address.");
    expect(await problem({ toEmail: "x@example.org" })).toContain("can only go to an admin");
    postmark(app, 500);
    expect(app.logged).toEqual([]);
    expect(await problem({ toEmail: "x@example.org" })).toBe("It didn't send. Try again.");
    expect(await forwards(app, id)).toHaveLength(0);
  }));
});

describe("owning", () => {
  test("Assign to me takes an email once; only its owner hands it on", () => inApp(async (app) => {
    const [first, second, third] = [await app.helper(["inbox"], { first: "Fern" }), await app.helper(["inbox"]), await app.helper(["inbox"])];
    const { id, path } = await email(app);
    expect((await app.as(first).post(path, { intent: "claim" })).location).toBe(`${path}?done=claimed`);
    expect((await app.as(second).post(path, { intent: "claim" })).location).toBe(`${path}?done=owned`);

    const taken = await app.as(second).post(path, { intent: "reassign", to: third.id });
    expect(taken.status).toBe(403);
    expect(taken.actionData.problem).toBe("Fern Example owns this email, so only they can hand it on.");
    expect((await app.as(first).post(path, { intent: "reassign", to: third.id })).location).toBe("/admin/inbox");
    expect(await row(app, id)).toMatchObject({ assigned_to: third.id, read_at: null });
  }));

  test("an email can't be handed to someone who can't open the inbox", () => inApp(async (app) => {
    const [helper, member, gone] = [await app.helper(["inbox"]), await app.member(), await app.helper(["inbox"])];
    await app.db`update public.profiles set deactivated_at = now() where id = ${gone.id}`;
    const { id, path } = await email(app);
    for (const to of [member.id, gone.id, "", "x"]) {
      expect((await app.as(helper).post(path, { intent: "reassign", to })).actionData).toEqual({ problem: "Choose an admin to hand it to." });
    }
    expect(await row(app, id)).toMatchObject({ assigned_to: null });
  }));

  test("Mark as unread, Delete and Restore change it for the team; an unknown action is refused", () => inApp(async (app) => {
    const helper = await app.helper(["inbox"]);
    const { id, path } = await email(app, helper);
    await app.as(helper).get(path);
    expect((await app.as(helper).post(path, { intent: "unread" })).location).toBe("/admin/inbox");
    expect(await row(app, id)).toMatchObject({ read_at: null });
    expect((await app.as(helper).post(path, { intent: "delete" })).location).toBe("/admin/inbox");
    const deleted = await app.as(helper).get(path);
    expect(deleted.text).toContain("Restore to inbox");
    expect((await app.as(helper).post(path, { intent: "restore" })).location).toBe(`${path}?done=restored`);
    expect(await row(app, id)).toMatchObject({ deleted_at: null, deleted_by: null });
    expect((await app.as(helper).post(path, { intent: "burn" })).status).toBe(400);
  }));
});
