import { describe, expect, test } from "vitest";

import { connectTestApp, type TestApp } from "../../test/app";
import type { Person } from "../../test/factories";

const { inApp } = connectTestApp();

const words = (text: string) => JSON.stringify({ type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text }] }] });

/** Gives `to` one notification for each of `texts`: comments by `from` on their post. Answers with their ids, oldest first. */
async function notified(app: TestApp, to: Person, from: Person, texts: string[]): Promise<number[]> {
  await app.as(to).post("/members/community", { intent: "post", doc: words("A post") });
  const [post] = await app.db`select id from public.community_posts where author_id = ${to.id}`;
  for (const text of texts) await app.as(from).post("/members/community", { intent: "comment", id: post!.id, doc: words(text) });
  return (await app.db`select id from public.notifications where recipient_id = ${to.id} order by id`).map((row) => Number(row.id));
}

const list = async (app: TestApp, who: Person) => (await app.as(who).get("/members/alerts?list")).json();
const unread = async (app: TestApp, who: Person) =>
  (await list(app, who)).notifications.filter((n: { read: boolean }) => !n.read).map((n: { id: number }) => n.id).sort((a: number, b: number) => a - b);
const count = async (app: TestApp, who: Person) => (await app.as(who).get("/members/alerts")).json().notifications;

describe("the bell", () => {
  test("says who commented and what they wrote, in the member's time zone", () => inApp(async (app) => {
    const [ada, grace] = [await app.member(), await app.member({ first: "Grace" })];
    await notified(app, ada, grace, ["Lovely"]);
    await app.db`update public.profiles set time_zone = 'Asia/Tokyo' where id = ${ada.id}`;
    expect(await list(app, ada)).toMatchObject({
      zone: "Asia/Tokyo",
      notifications: [{ kind: "comment", place: "community", actorName: "Grace Example", excerpt: "Lovely", read: false }],
    });
    expect((await list(app, grace)).notifications).toEqual([]);
  }));

  test("seeing them clears the number, and reading takes the dots off, one or all up to the latest shown", () => inApp(async (app) => {
    const [ada, grace] = [await app.member(), await app.member()];
    const [first, second, third] = await notified(app, ada, grace, ["One", "Two", "Three"]) as [number, number, number];
    const mark = (intent: string, id: number) => app.as(ada).post("/members/alerts", { intent, id });
    expect(await count(app, ada)).toBe(3);
    expect((await mark("seen", second)).json()).toEqual({ ok: true });
    expect(await count(app, ada)).toBe(1);
    expect(await unread(app, ada)).toEqual([first, second, third]);

    await mark("read", third);
    expect(await count(app, ada)).toBe(0);
    expect(await unread(app, ada)).toEqual([first, second]);
    await mark("read-all", first);
    expect(await unread(app, ada)).toEqual([second]);
  }));

  test("nobody marks another member's", () => inApp(async (app) => {
    const [ada, grace] = [await app.member(), await app.member()];
    const ids = await notified(app, ada, grace, ["One"]);
    for (const intent of ["seen", "read", "read-all"]) await app.as(grace).post("/members/alerts", { intent, id: ids[0] });
    expect(await count(app, ada)).toBe(1);
    expect(await unread(app, ada)).toEqual(ids);
  }));

  test("a mark without a notification's id, or of an unknown kind, is refused", () => inApp(async (app) => {
    const ada = await app.member();
    for (const id of ["", "0", "-3", "1.5", "abc", "99999999999999999999"]) expect((await app.as(ada).post("/members/alerts", { intent: "seen", id })).status, id).toBe(404);
    expect((await app.as(ada).post("/members/alerts", { intent: "forget", id: 1 })).status).toBe(400);
  }));
});

describe("an open chat's version", () => {
  test("changes with each message and reaction, and tells nothing to anyone outside the chat", () => inApp(async (app) => {
    const [ada, grace, eve] = [await app.member(), await app.member(), await app.admin()];
    const version = async (who: Person, chat: string) => (await app.as(who).get(`/members/alerts?chat=${chat}`)).json().version;
    const seen = [await version(ada, grace.id)];
    await app.as(ada).post(`/members/chats/${grace.id}`, { doc: words("Hello") });
    seen.push(await version(ada, grace.id));
    const [message] = await app.db`select id from public.chat_messages where sender_id = ${ada.id}`;
    await app.as(grace).post(`/members/chats/${ada.id}`, { intent: "react", message: String(message!.id), emoji: "👍" });
    seen.push(await version(ada, grace.id));
    expect(new Set(seen).size).toBe(3);
    expect(await version(grace, ada.id)).toBe(seen[2]);

    const { location } = await app.as(ada).post("/members/chats", { name: "Owls", person: grace.id });
    const group = location!.split("/").at(-1)!;
    expect(await version(grace, group)).not.toBe("0-0");
    expect(await version(eve, group)).toBe("0-0");
    expect((await app.as(ada).get("/members/alerts?chat=grace")).status).toBe(404);
  }));
});
