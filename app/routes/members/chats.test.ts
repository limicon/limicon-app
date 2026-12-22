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
});
