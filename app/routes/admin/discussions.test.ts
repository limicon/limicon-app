import { describe, expect, test } from "vitest";

import { connectTestApp, type TestApp } from "../../test/app";
import type { Person } from "../../test/factories";
import { pngFile } from "../../test/media";

const { inApp } = connectTestApp();

/** Words as the editor posts them. */
const words = (text: string) => JSON.stringify({ type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text }] }] });

const organizer = (app: TestApp, first: string) => app.admin({ first, teams: ["organizing"] });

/** Posts to Discussions, and gives the post as its writer's page shows it. */
async function post(app: TestApp, who: Person, text: string) {
  expect((await app.as(who).post("/admin/discussions", { intent: "post", doc: words(text) })).actionData).toEqual({ ok: true });
  const [row] = await app.db<{ id: string }[]>`select id from public.discussion_posts where author_id = ${who.id} and body = ${text}`;
  return row!.id;
}

const read = async (app: TestApp, who: Person, id: string) => (await app.as(who).get(`/admin/discussions?post=${id}`)).data("routes/admin/discussions").posts[0];

describe("Discussions", () => {
  test("a post, a comment and a reply show together, each with who wrote it", () => inApp(async (app) => {
    const [ada, bo] = [await organizer(app, "Ada"), await organizer(app, "Bo")];
    const id = await post(app, ada, "Venue ideas?");
    const send = (who: Person, fields: Record<string, string>) => app.as(who).post("/admin/discussions", { intent: "comment", id, ...fields });
    await send(bo, { doc: words("The barn") });
    const comment = (await read(app, ada, id)).threads[0];
    await send(ada, { doc: words("Too cold"), parentId: comment.id });

    const shown = await read(app, bo, id);
    expect(shown).toMatchObject({ authorName: "Ada Example", body: "Venue ideas?", commentCount: 2 });
    expect(shown.threads).toEqual([expect.objectContaining({ authorName: "Bo Example", body: "The barn", replies: [expect.objectContaining({ body: "Too cold" })] })]);

    expect((await send(bo, { doc: words("Hi"), parentId: crypto.randomUUID() })).actionData).toEqual({ ok: false, problem: "That isn't here any more, so your comment wasn't posted." });
    expect((await send(bo, { doc: "" })).actionData).toEqual({ ok: false, problem: "Write something or add a picture first." });
  }));

  test("nobody changes or deletes what someone else wrote", () => inApp(async (app) => {
    const [ada, bo] = [await organizer(app, "Ada"), await organizer(app, "Bo")];
    const id = await post(app, ada, "Mine");
    await app.as(ada).post("/admin/discussions", { intent: "comment", id, doc: words("Also mine") });
    const comment = (await read(app, ada, id)).threads[0].id;
    for (const [kind, target] of [["post", id], ["comment", comment]] as const) {
      expect((await app.as(bo).post("/admin/discussions", { intent: "edit", kind, id: target, doc: words("Bo was here") })).status).toBe(404);
      await app.as(bo).post("/admin/discussions", { intent: "delete", kind, id: target });
    }
    expect(await read(app, bo, id)).toMatchObject({ body: "Mine", editedAt: null, threads: [{ body: "Also mine", editedAt: null }] });

    await app.as(ada).post("/admin/discussions", { intent: "edit", kind: "post", id, doc: words("Still mine") });
    expect(await read(app, bo, id)).toMatchObject({ body: "Still mine", editedAt: expect.any(Date) });
    await app.as(ada).post("/admin/discussions", { intent: "delete", kind: "post", id });
    expect(await read(app, bo, id)).toBeUndefined();
  }));

  test("what's new counts for each person until they've seen it, and an ignored post stays quiet", () => inApp(async (app) => {
    const [ada, bo] = [await organizer(app, "Ada"), await organizer(app, "Bo")];
    await app.db`update public.admin_permissions set granted_at = now() - interval '1 day' where profile_id in (${ada.id}, ${bo.id})`;
    const [row] = await app.db<{ id: string }[]>`
      insert into public.discussion_posts (author_id, body, mentions, created_at) values (${ada.id}, 'Budget', '[]', now() - interval '1 hour') returning id`;
    const id = row!.id;
    const fresh = async (who: Person) => (await read(app, who, id)).fresh;
    expect([await fresh(ada), await fresh(bo)]).toEqual([0, 1]);
    await app.as(bo).post("/admin/discussions", { intent: "seen", id, at: new Date(Date.now() - 2 * 3600_000).toISOString() });
    expect(await fresh(bo)).toBe(1);
    await app.as(bo).post("/admin/discussions", { intent: "seen", id, at: new Date().toISOString() });
    expect(await fresh(bo)).toBe(0);

    await app.as(bo).post("/admin/discussions", { intent: "ignore", id, on: 1 });
    await app.db`insert into public.discussion_comments (post_id, author_id, body, mentions, created_at) values (${id}, ${ada.id}, 'More', '[]', now() + interval '1 hour')`;
    expect(await read(app, bo, id)).toMatchObject({ ignored: true, fresh: 0 });
    expect((await app.as(bo).post("/admin/discussions", { intent: "seen", id, at: "whenever" })).status).toBe(400);
  }));

  test("an open page hears of a reaction, and of one emoji swapped for another", () => inApp(async (app) => {
    const [ada, bo] = [await organizer(app, "Ada"), await organizer(app, "Bo")];
    const id = await post(app, ada, "Shall we?");
    const version = async () => (await app.as(ada).get("/admin/discussions/version")).json().version;
    const react = (emoji: string) => app.as(bo).post("/admin/discussions", { intent: "react", target: "post", id, emoji });
    const versions = [await version()];
    for (const emoji of ["👍", "🎉"]) {
      await react(emoji);
      versions.push(await version());
    }
    expect(versions[1]).not.toBe(versions[0]);
    expect(versions[2]).not.toBe(versions[1]);

    const who = await app.as(ada).get(`/admin/discussions/reactions?target=post&id=${id}`);
    expect(who.json().people).toEqual([expect.objectContaining({ name: "Bo Example", emoji: "🎉" })]);
    expect((await react("lol")).status).toBe(400);
    expect((await app.as(ada).get(`/admin/discussions/reactions?target=session&id=${id}`)).status).toBe(404);
  }));

  test("a post becomes a task, which its page links back to for the Organizing Team only", () => inApp(async (app) => {
    const [ada, tech] = [await organizer(app, "Ada"), await app.admin({ teams: ["tech"] })];
    const id = await post(app, ada, "Book the hall");
    const make = (fields: Record<string, string>) => app.as(ada).post("/admin/discussions", { intent: "task", kind: "post", id, ...fields });
    expect((await make({ title: " " })).actionData).toEqual({ ok: false, problem: "Give the task a name." });
    expect((await make({ title: "Book  the hall", person: tech.id })).actionData).toEqual({ ok: true });
    const [task] = (await read(app, ada, id)).tasks;
    expect(task).toMatchObject({ title: "Book the hall", done: false });
    const discussedIn = async (who: Person) => (await app.as(who).get(`/admin/tasks/${task.id}`)).data("routes/admin/tasks-task").discussedIn;
    expect([await discussedIn(ada), await discussedIn(tech)]).toEqual([id, null]);
    expect((await app.as(ada).post("/admin/discussions", { intent: "task", kind: "post", id: crypto.randomUUID(), title: "Late" })).actionData.ok).toBe(false);
  }));

  test("a picture is sent with a post, and opens only by its own kind of name", () => inApp(async (app) => {
    const ada = await organizer(app, "Ada");
    const { key, url } = (await app.as(ada).post("/admin/discussions/pictures", { file: pngFile() })).actionData;
    const opened = await app.as(ada).get(url);
    expect(opened.status).toBe(200);
    expect(opened.headers.get("Content-Type")).toBe("image/png");
    expect(opened.headers.get("Cache-Control")).toContain("private");
    expect((await app.as(ada).post("/admin/discussions", { intent: "post", doc: "", imageKey: key })).actionData).toEqual({ ok: true });
    // Another feature's picture can't be passed off as one of these.
    expect((await app.as(ada).post("/admin/discussions", { intent: "post", doc: words("x"), imageKey: key.replace("discuss/", "chat/") })).actionData).toEqual({ ok: false, problem: "Upload the picture again." });
    expect((await app.as(ada).get("/admin/discussions/pictures/nope.png")).status).toBe(404);
    expect((await app.as(ada).post("/admin/discussions/pictures", { file: new File(["<svg/>"], "x.png", { type: "image/png" }) })).status).toBeGreaterThanOrEqual(400);
  }));

  test("a post naming nothing, or an unknown action, is refused", () => inApp(async (app) => {
    const ada = await organizer(app, "Ada");
    expect((await app.as(ada).post("/admin/discussions", { intent: "delete" })).status).toBe(404);
    expect((await app.as(ada).post("/admin/discussions", { intent: "burn", id: crypto.randomUUID() })).status).toBe(400);
  }));
});

test("phone alerts turn on for the browser asking, and only its own person turns them off", () => inApp(async (app) => {
  const [ada, bo] = [await organizer(app, "Ada"), await organizer(app, "Bo")];
  for (const who of [ada, bo]) await app.db`insert into auth.sessions (id, user_id, created_at, updated_at) values (${who.sessionId}, ${who.id}, now(), now())`;
  const pair = (await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"])) as CryptoKeyPair;
  const base64url = (bytes: Uint8Array) => Buffer.from(bytes).toString("base64url");
  const device = {
    endpoint: `https://fcm.googleapis.com/fcm/send/${crypto.randomUUID()}`,
    p256dh: base64url(new Uint8Array(await crypto.subtle.exportKey("raw", pair.publicKey))),
    auth: base64url(crypto.getRandomValues(new Uint8Array(16))),
  };
  const alerts = async (who: Person, intent: string, fields: object = device) => app.as(who).post("/admin/phone-alerts", { intent, ...fields });
  expect((await alerts(ada, "on")).status).toBe(503);

  app.env.PUSH_KEY = "test";
  expect((await alerts(ada, "on", { ...device, endpoint: "https://evil.example.org/x" })).status).toBe(400);
  expect((await alerts(ada, "check")).json()).toEqual({ on: false });
  expect((await alerts(ada, "on")).json()).toEqual({ on: true });
  await alerts(bo, "off");
  expect((await alerts(ada, "check")).json()).toEqual({ on: true });
  expect((await alerts(ada, "off")).json()).toEqual({ on: false });
  expect((await alerts(ada, "check")).json()).toEqual({ on: false });
  expect((await alerts(ada, "burn")).status).toBe(400);
}));
