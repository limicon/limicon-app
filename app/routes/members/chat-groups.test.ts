import { describe, expect, test } from "vitest";

import { connectTestApp, type TestApp } from "../../test/app";
import type { Person } from "../../test/factories";
import { pngFile } from "../../test/media";

const { inApp } = connectTestApp();

const ROUTE = "routes/members/chat-group";
const words = (text: string) => JSON.stringify({ type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text }] }] });

/** Starts a group as `organizer` with `people`, and answers with its address. */
async function started(app: TestApp, organizer: Person, people: Person[], name = "Night owls"): Promise<string> {
  const { location } = await app.as(organizer).post("/members/chats", { name, person: people.map((p) => p.id) });
  expect(location).toMatch(/^\/members\/chats\/groups\/[0-9a-f-]{36}$/);
  return location!;
}

const change = (app: TestApp, who: Person, group: string, intent: string, fields: Record<string, string | string[]> = {}) => app.as(who).post(group, { intent, ...fields });

const people = async (app: TestApp, who: Person, group: string): Promise<string[]> =>
  (await app.as(who).get(group)).data(ROUTE).group.people.map((p: { id: string }) => p.id);

describe("starting a group", () => {
  test("needs a name and someone who takes messages", () => inApp(async (app) => {
    const [ada, grace, quiet] = [await app.member(), await app.member(), await app.member()];
    await app.db`update public.profiles set allow_messages = false where id = ${quiet.id}`;
    const nobody = "Nobody was added. They may have turned off private messages, or be in the group already.";
    const cases = [
      [ada, { name: "  ", person: grace.id }, "Give the group a name, up to 80 characters."],
      [ada, { name: "n".repeat(81), person: grace.id }, "Give the group a name, up to 80 characters."],
      [ada, { name: "Owls" }, "Add at least one person."],
      [ada, { name: "Owls", person: [ada.id, "someone"] }, "Add at least one person."],
      [ada, { name: "Owls", person: quiet.id }, nobody],
      [ada, { name: "Owls", person: Array.from({ length: 50 }, () => crypto.randomUUID()) }, "A group can have up to 50 people."],
      [quiet, { name: "Owls", person: grace.id }, "Your private messages are off. Turn them on in Settings first."],
    ] as const;
    for (const [who, fields, problem] of cases) expect((await app.as(who).post("/members/chats", fields)).actionData).toEqual({ ok: false, problem });
    expect(await app.db`select 1 from public.chat_group_members where profile_id in ${app.db([ada.id, grace.id, quiet.id])}`).toHaveLength(0);
  }));

  test("opens it, and puts it in everyone's chats, naming who's in it", () => inApp(async (app) => {
    const [ada, grace, lin] = [await app.member({ first: "Ada" }), await app.member({ first: "Grace" }), await app.member({ first: "Lin" })];
    const group = await started(app, ada, [grace, lin], "  Night   owls ");
    expect(await people(app, grace, group)).toEqual([ada.id, grace.id, lin.id]);
    const { text } = await app.as(lin).get("/members/chats");
    expect(text).toContain("Night owls · 3 people");
    expect(text).toContain("Ada Example started the group with Grace Example and Lin Example");
  }));
});

describe("a group chat", () => {
  test("is closed to everyone else, admins included, whatever they try", () => inApp(async (app) => {
    const [ada, grace, boss] = [await app.member(), await app.member(), await app.admin()];
    const group = await started(app, ada, [grace]);
    const { key } = (await app.as(ada).post("/members/chats/pictures", { file: pngFile() })).actionData;
    await change(app, ada, group, "send", { doc: words("Just us"), imageKey: key });
    const [message] = await app.db`select id from public.chat_messages where image_key = ${key}`;

    const outside = await app.as(boss).get(group);
    expect(outside.location).toBe("/members/chats");
    const tries = {
      send: { doc: words("Hello") }, react: { message: String(message!.id), emoji: "👍" }, add: { person: boss.id },
      rename: { name: "Mine now" }, remove: { person: grace.id }, leave: {},
    };
    for (const [intent, fields] of Object.entries(tries)) expect((await change(app, boss, group, intent, fields)).location, intent).toBe("/members/chats");
    expect((await app.as(boss).get(`/members/chats/reactions?message=${message!.id}`)).json()).toEqual({ people: [] });
    expect((await app.as(boss).get(`/members/chats/pictures/${key.replace("chat/", "")}`)).status).toBe(404);
    expect((await app.as(grace).get(`/members/chats/pictures/${key.replace("chat/", "")}`)).status).toBe(200);

    const { group: after } = (await app.as(ada).get(group)).data(ROUTE);
    expect(after.name).toBe("Night owls");
    expect(after.people).toHaveLength(2);
    expect(after.messages.at(-1)).toMatchObject({ body: "Just us", reactions: { counts: [] } });
  }));

  test("someone added later sees and reacts only to what's said from then on", () => inApp(async (app) => {
    const [ada, grace, lin] = [await app.member({ first: "Ada" }), await app.member(), await app.member({ first: "Lin" })];
    const group = await started(app, ada, [grace]);
    await change(app, ada, group, "send", { doc: words("Before Lin") });
    expect((await change(app, grace, group, "add", { person: lin.id })).actionData).toEqual({ ok: true });
    await change(app, ada, group, "send", { doc: words("After Lin") });

    const page = await app.as(lin).get(group);
    expect(page.text).toContain("After Lin");
    expect(page.text).not.toContain("Before Lin");
    const rows = await app.db`select id, body from public.chat_messages where sender_id = ${ada.id} and body like '% Lin'`;
    for (const { id } of rows) await change(app, lin, group, "react", { message: String(id), emoji: "👍" });
    const { messages } = (await app.as(ada).get(group)).data(ROUTE).group;
    const reactions = Object.fromEntries(messages.map((m: { body: string; reactions: { counts: unknown[] } }) => [m.body, m.reactions.counts.length]));
    expect(reactions).toMatchObject({ "Before Lin": 0, "After Lin": 1 });
  }));

  test("only its organizer removes people, who then can't open it, and the next in line takes over when they leave", () => inApp(async (app) => {
    const [ada, grace, lin] = [await app.member(), await app.member({ first: "Grace" }), await app.member({ first: "Lin" })];
    const group = await started(app, ada, [grace, lin]);
    const refused = { ok: false, problem: "Only the group's organizer can remove people." };
    expect((await change(app, grace, group, "remove", { person: lin.id })).actionData).toEqual(refused);
    expect((await change(app, ada, group, "remove", { person: ada.id })).actionData).toEqual(refused);
    expect((await change(app, ada, group, "remove", { person: "Lin" })).status).toBe(404);

    expect((await change(app, ada, group, "leave")).location).toBe("/members/chats");
    expect((await app.as(ada).get(group)).location).toBe("/members/chats");
    expect((await change(app, grace, group, "remove", { person: lin.id })).actionData).toEqual({ ok: true });
    expect((await app.as(lin).get(group)).location).toBe("/members/chats");
    expect(await people(app, grace, group)).toEqual([grace.id]);
  }));

  test("turning messages off leaves someone reading only, and they can still leave", () => inApp(async (app) => {
    const [ada, grace, lin] = [await app.member(), await app.member(), await app.member()];
    const group = await started(app, ada, [grace]);
    await app.db`update public.profiles set allow_messages = false where id = ${grace.id}`;
    const off = { ok: false, problem: "Your private messages are off. Turn them on in Settings first." };
    for (const [intent, fields] of [["send", { doc: words("Hi") }], ["add", { person: lin.id }], ["rename", { name: "New" }]] as const) {
      expect((await change(app, grace, group, intent, fields)).actionData, intent).toEqual(off);
    }
    expect((await app.as(grace).get(group)).text).toContain("Your private messages are off.");
    expect((await change(app, grace, group, "leave")).location).toBe("/members/chats");
    expect(await people(app, ada, group)).toEqual([ada.id]);
  }));

  test("a change that's empty, or that it doesn't have, is refused", () => inApp(async (app) => {
    const [ada, grace] = [await app.member(), await app.member()];
    const group = await started(app, ada, [grace]);
    const cases = [
      ["send", { doc: words("") }, "Write a message or add a picture first."],
      ["add", {}, "Choose who to add first."],
      ["add", { person: "Grace" }, "Choose who to add first."],
      ["add", { person: grace.id }, "Nobody was added. They may have turned off private messages, or be in the group already."],
      ["rename", { name: " " }, "Give the group a name, up to 80 characters."],
    ] as const;
    for (const [intent, fields, problem] of cases) expect((await change(app, ada, group, intent, fields)).actionData).toEqual({ ok: false, problem });
    expect((await change(app, ada, group, "react", { message: "1", emoji: "no" })).status).toBe(400);
    expect((await change(app, ada, group, "disband")).status).toBe(400);
    expect((await app.as(ada).get("/members/chats/groups/owls")).status).toBe(404);
    expect((await app.as(ada).post("/members/chats/groups/owls", { intent: "leave" })).status).toBe(404);
  }));
});
