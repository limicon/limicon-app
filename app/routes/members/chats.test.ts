import { describe, expect, test } from "vitest";

import { connectTestApp } from "../../test/app";
import { pngFile } from "../../test/media";

const { inApp } = connectTestApp();

/** A message as the editor posts it. */
const words = (text: string) => JSON.stringify({ type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text }] }] });

describe("a private chat", () => {
  test("shows both people's messages, and marks them read for whoever opens it", () => inApp(async (app) => {
    const ada = await app.member({ first: "Ada" });
    const grace = await app.member({ first: "Grace" });
    const sent = await app.as(ada).post(`/members/chats/${grace.id}`, { doc: words("Hello <Grace>") });
    expect(sent.actionData).toEqual({ ok: true });

    expect((await app.as(grace).get("/members/alerts")).json()).toMatchObject({ messages: 1 });
    const page = await app.as(grace).get(`/members/chats/${ada.id}`);
    expect(page.status).toBe(200);
    expect(page.text).toContain("Hello <Grace>");
    expect((await app.as(grace).get("/members/alerts")).json()).toMatchObject({ messages: 0 });
  }));
  test("a picture goes only from whoever uploaded it, and only the chat's two people can open it", () => inApp(async (app) => {
    const [ada, grace, eve] = [await app.member({ first: "Ada" }), await app.member({ first: "Grace" }), await app.admin()];
    const { key } = (await app.as(ada).post("/members/chats/pictures", { file: pngFile() })).actionData;
    const open = async (who: typeof ada) => (await app.as(who).get(`/members/chats/pictures/${key.replace("chat/", "")}`)).status;
    expect([await open(ada), await open(grace), await open(eve)]).toEqual([200, 404, 404]);

    const passedOn = await app.as(eve).post(`/members/chats/${grace.id}`, { doc: "", imageKey: key });
    expect(passedOn.actionData).toEqual({ ok: false, problem: "Upload the picture again." });
    expect((await app.as(ada).post(`/members/chats/${grace.id}`, { doc: "", imageKey: key })).actionData).toEqual({ ok: true });
    expect([await open(ada), await open(grace), await open(eve)]).toEqual([200, 200, 404]);
  }));

  test("refuses an empty or endless message", () => inApp(async (app) => {
    const [ada, grace] = [await app.member(), await app.member()];
    const send = (fields: Record<string, string>) => app.as(ada).post(`/members/chats/${grace.id}`, fields);
    expect((await send({ doc: words(" ") })).actionData).toEqual({ ok: false, problem: "Write a message or add a picture first." });
    expect((await send({})).actionData).toEqual({ ok: false, problem: "Write a message or add a picture first." });
    expect((await send({ doc: words("x".repeat(5001)) })).actionData).toEqual({ ok: false, problem: "Keep it to 5,000 characters." });
    expect(await app.db`select 1 from public.chat_messages where sender_id = ${ada.id}`).toHaveLength(0);
  }));

  test("whoever turns messages off can read but not write, and nobody can write to them", () => inApp(async (app) => {
    const [ada, grace] = [await app.member({ first: "Ada" }), await app.member({ first: "Grace" })];
    await app.as(ada).post(`/members/chats/${grace.id}`, { doc: words("Before") });
    await app.db`update public.profiles set allow_messages = false where id = ${grace.id}`;
    const refused = { ok: false, problem: "Your message wasn't sent: you can't message each other right now." };
    expect((await app.as(ada).post(`/members/chats/${grace.id}`, { doc: words("After") })).actionData).toEqual(refused);
    expect((await app.as(grace).post(`/members/chats/${ada.id}`, { doc: words("After") })).actionData).toEqual(refused);

    const hers = await app.as(grace).get(`/members/chats/${ada.id}`);
    expect(hers.text).toContain("Before");
    expect(hers.text).toContain("Your private messages are off.");
    expect((await app.as(ada).get(`/members/chats/${grace.id}`)).text).toContain("Grace Example isn't taking private messages right now.");
  }));

  test("isn't found for oneself, a stranger, or someone who was never a member", () => inApp(async (app) => {
    const [ada, former] = [await app.member(), await app.person()];
    for (const id of [ada.id, former.id, crypto.randomUUID(), "someone"]) expect((await app.as(ada).get(`/members/chats/${id}`)).status).toBe(404);
    expect((await app.as(ada).post(`/members/chats/${former.id}`, { doc: words("Hello") })).status).toBe(404);
    expect((await app.as(ada).post("/members/chats/someone", { doc: words("Hello") })).status).toBe(404);
    expect(await app.db`select 1 from public.chats where ${ada.id} in (member_a, member_b)`).toHaveLength(0);
  }));

  test("each person reacts to a message, and only the chat's two people see who did", () => inApp(async (app) => {
    const [ada, grace, eve] = [await app.member({ first: "Ada" }), await app.member({ first: "Grace" }), await app.admin()];
    await app.as(ada).post(`/members/chats/${grace.id}`, { doc: words("Hello") });
    const message = String((await app.db`select id from public.chat_messages where sender_id = ${ada.id}`)[0]!.id);
    const react = (fields: Record<string, string | undefined>) => app.as(grace).post(`/members/chats/${ada.id}`, { intent: "react", ...fields });
    expect((await react({ message, emoji: "🎉" })).actionData).toEqual({ ok: true });
    for (const fields of [{ message, emoji: "hooray" }, { message: "first", emoji: "🎉" }, { emoji: "🎉" }]) expect((await react(fields)).status).toBe(400);

    const reactors = async (who: typeof ada) => (await app.as(who).get(`/members/chats/reactions?message=${message}`)).json().people;
    expect(await reactors(ada)).toEqual([{ id: grace.id, name: "Grace Example", avatarKey: null, emoji: "🎉" }]);
    expect(await reactors(eve)).toEqual([]);
    expect((await app.as(ada).get("/members/chats/reactions?message=x")).status).toBe(404);

    await app.db`update public.profiles set allow_messages = false where id = ${ada.id}`;
    expect((await react({ message, emoji: "" })).actionData).toEqual({ ok: false, problem: "You can't react here right now." });
  }));

  test("paging back through earlier messages doesn't mark the new ones read", () => inApp(async (app) => {
    const [ada, grace] = [await app.member(), await app.member()];
    for (const text of ["One", "Two"]) await app.as(ada).post(`/members/chats/${grace.id}`, { doc: words(text) });
    const [, second] = await app.db`select id from public.chat_messages where sender_id = ${ada.id} order by id`;
    const messages = async () => (await app.as(grace).get("/members/alerts")).json().messages;
    const page = await app.as(grace).get(`/members/chats/${ada.id}?before=${second!.id}`);
    expect(page.data("routes/members/chat")).toMatchObject({ earlier: true, chat: { messages: [{ body: "One" }] } });
    expect(await messages()).toBe(2);
    await app.as(grace).get(`/members/chats/${ada.id}?before=-1`);
    expect(await messages()).toBe(0);
  }));
});

describe("the list of chats", () => {
  test("shows each chat's last message, who sent it, and how many are new", () => inApp(async (app) => {
    const [ada, grace, lin] = [await app.member({ first: "Ada" }), await app.member({ first: "Grace" }), await app.member({ first: "Lin" })];
    expect((await app.as(ada).get("/members/chats")).text).toContain("No chats yet.");
    await app.as(grace).post(`/members/chats/${ada.id}`, { doc: words("Good morning") });
    await app.as(ada).post(`/members/chats/${lin.id}`, { doc: words("Good evening") });
    const { key } = (await app.as(grace).post("/members/chats/pictures", { file: pngFile() })).actionData;
    await app.as(grace).post(`/members/chats/${ada.id}`, { doc: "", imageKey: key });
    const { text } = await app.as(ada).get("/members/chats");
    expect(text).toMatch(/Grace Example.*Sent a picture 2 new.*Lin Example.*You: Good evening/);
    expect((await app.as(lin).get("/members/chats")).text).not.toContain("Sent a picture");
  }));

  test("New chat suggests members who take messages, never oneself", () => inApp(async (app) => {
    const last = `Zq${crypto.randomUUID().slice(0, 6)}`;
    const [ada, grace, quiet] = [await app.member({ first: "Ada", last }), await app.member({ first: "Grace", last }), await app.member({ first: "Quiet", last })];
    await app.db`update public.profiles set allow_messages = false where id = ${quiet.id}`;
    const page = await app.as(ada).get(`/members/chats/people?q=${last}`);
    expect(page.json()).toEqual({ people: [{ id: grace.id, name: `Grace ${last}`, avatarKey: null, isAdmin: false }] });
  }));
});

test("a chat picture has to be a picture, and its address has to be one", () => inApp(async (app) => {
  const ada = await app.member();
  const script = new File(["<script>alert(1)</script>"], "cat.png", { type: "image/png" });
  const refused = await app.as(ada).post("/members/chats/pictures", { file: script });
  expect([refused.status, refused.actionData]).toEqual([400, { error: "That file isn't the image its name says. Try another." }]);
  expect(app.media.files.size).toBe(0);
  for (const key of [`${crypto.randomUUID()}.png`, `${crypto.randomUUID()}.svg`, "x.png"]) expect((await app.as(ada).get(`/members/chats/pictures/${key}`)).status).toBe(404);
}));
