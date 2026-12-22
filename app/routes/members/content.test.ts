import { describe, expect, test } from "vitest";

import { connectTestApp, type TestApp } from "../../test/app";
import type { Person } from "../../test/factories";

const { inApp } = connectTestApp();

const HOUR = 3600_000;
const PAGE = "routes/members/content";
const UPLOAD = "/members/content/upload";

const endedSession = (app: TestApp, host: Person, title = "Over now", privacy = "members") =>
  app.session({ host, title, startsAt: new Date(Date.now() - 3 * HOUR) }).then(async (id) => {
    await app.db`update public.sessions set privacy = ${privacy} where id = ${id}`;
    return id;
  });
const json = (body: unknown) => ({ method: "POST", body: JSON.stringify(body), headers: { "Content-Type": "application/json" } });
const step = (app: TestApp, who: Person, query: Record<string, string>, body: unknown) =>
  app.as(who).send(`${UPLOAD}?${new URLSearchParams(query)}`, typeof body === "string" ? { method: "POST", body } : json(body));

/** Uploads a file as the form does, and returns its key. */
async function uploaded(app: TestApp, who: Person, name: string, text = "0123456789"): Promise<string> {
  const { key, uploadId } = (await step(app, who, { step: "start" }, { name, size: text.length })).actionData;
  const { etag } = (await step(app, who, { step: "part", part: "1", key, uploadId }, text)).actionData;
  expect((await step(app, who, { step: "complete", key, uploadId }, { parts: [{ partNumber: 1, etag }] })).actionData).toEqual({ key });
  return key;
}
const file = (key: string, name: string, size = 1) => JSON.stringify({ key, name, size });
const share = (app: TestApp, who: Person, id: string, fields: Record<string, string | string[]>) =>
  app.as(who).post(`/members/feedback/content/${id}`, { intent: "submit", ...fields });
const statusOf = async (app: TestApp, who: Person, key: string) => (await app.as(who).get(`/members/content/files/${key.replace("content/", "")}`)).status;

describe("uploading session content", () => {
  test("is only for hosts of a session that has ended", () => inApp(async (app) => {
    const [host, early, member, admin] = [await app.member(), await app.member(), await app.member(), await app.admin()];
    await endedSession(app, host);
    await app.session({ host: early });
    const start = async (who: Person) => (await step(app, who, { step: "start" }, { name: "slides.pdf", size: 10 })).status;
    expect([await start(host), await start(early), await start(member), await start(admin)]).toEqual([200, 403, 403, 403]);
  }));

  test.each([
    ["a type of file that isn't taken", { step: "start" }, { name: "page.html", size: 5 }, 400],
    ["an empty file", { step: "start" }, { name: "a.pdf", size: 0 }, 400],
    ["a file over the limit", { step: "start" }, { name: "a.mp4", size: 6 * 1024 ** 3 }, 413],
    ["a start that isn't JSON", { step: "start" }, "not json", 400],
    ["a key that isn't an upload's", { step: "part", part: "1", key: "voice/abc.ogg", uploadId: "u" }, "x", 400],
    ["a part number out of range", { step: "part", part: "0", key: "content/00000000-0000-4000-8000-000000000000.pdf", uploadId: "u" }, "x", 400],
    ["an upload that isn't going on", { step: "part", part: "1", key: "content/00000000-0000-4000-8000-000000000000.pdf", uploadId: "u" }, "x", 400],
    ["finishing with no parts", { step: "complete", key: "content/00000000-0000-4000-8000-000000000000.pdf", uploadId: "u" }, { parts: [] }, 400],
    ["a step it doesn't know", { step: "rename", key: "content/00000000-0000-4000-8000-000000000000.pdf", uploadId: "u" }, {}, 400],
  ])("refuses %s", (_, query, body, status) => inApp(async (app) => {
    const host = await app.member();
    await endedSession(app, host);
    const page = await step(app, host, query as Record<string, string>, body);
    expect(page.status).toBe(status);
    expect(page.actionData.error).toEqual(expect.any(String));
    expect(app.media.files.size).toBe(0);
  }));

  test("an abandoned upload can't be finished", () => inApp(async (app) => {
    const host = await app.member();
    await endedSession(app, host);
    const { key, uploadId } = (await step(app, host, { step: "start" }, { name: "a.pdf", size: 3 })).actionData;
    const { etag } = (await step(app, host, { step: "part", part: "1", key, uploadId }, "abc")).actionData;
    expect((await step(app, host, { step: "abort", key, uploadId }, {})).actionData).toEqual({ ok: true });
    expect((await step(app, host, { step: "complete", key, uploadId }, { parts: [{ partNumber: 1, etag }] })).status).toBe(400);
    expect(app.media.files.size).toBe(0);
  }));
});

describe("sharing session content", () => {
  test("a file opens for members once the form is submitted, with its real size", () => inApp(async (app) => {
    const [host, member, admin, bookkeeper] = [await app.member(), await app.member(), await app.admin(), await app.helper(["orders"])];
    const id = await endedSession(app, host);
    const key = await uploaded(app, host, "slides.pdf");
    const open = async () => [await statusOf(app, host, key), await statusOf(app, member, key), await statusOf(app, admin, key), await statusOf(app, bookkeeper, key)];
    expect(await open()).toEqual([200, 404, 200, 404]);
    expect((await share(app, host, id, { intent: "draft", file: file(key, "slides.pdf", 999) })).location).toContain("draft=1");
    expect(await open()).toEqual([200, 404, 200, 404]);
    const [draft] = (await app.as(host).get(`/members/feedback/content/${id}`)).data("routes/members/feedback-form").content.files;
    expect((await share(app, host, id, { file: JSON.stringify(draft) })).location).toContain("sent=1");
    expect(await open()).toEqual([200, 200, 200, 200]);
    const page = await app.as(member).get("/members/content");
    expect(page.data(PAGE).media[id].files).toMatchObject([{ name: "slides.pdf", size: 10 }]);

    // Taken off the form, it's private again.
    await share(app, host, id, {});
    expect(await open()).toEqual([200, 404, 200, 404]);
  }));

  test("someone else's file can't be put on a form", () => inApp(async (app) => {
    const [host, other] = [await app.member(), await app.member()];
    const id = await endedSession(app, host);
    await endedSession(app, other);
    const key = await uploaded(app, other, "private.pdf");
    for (const intent of ["draft", "submit"]) {
      expect((await share(app, host, id, { intent, file: file(key, "mine.pdf") })).actionData.errors.files).toContain("didn't finish uploading");
    }
    expect(await statusOf(app, host, key)).toBe(404);
  }));

  test("a participants-only recording is listed for everyone but opens only for people who came, admins included", () => inApp(async (app) => {
    const [host, came, away, admin] = [await app.member(), await app.member(), await app.member(), await app.admin()];
    const id = await endedSession(app, host, "Private talk", "participants");
    await app.db`insert into public.session_attendance (session_id, profile_id) values (${id}, ${came.id})`;
    const key = await uploaded(app, host, "talk.mp4");
    // Kept from admins from the moment it's in a draft.
    await share(app, host, id, { intent: "draft", recordingKinds: "file", recordingFile: file(key, "talk.mp4") });
    expect(await statusOf(app, admin, key)).toBe(404);
    await share(app, host, id, { recordingKinds: ["file", "link"], recordingFile: file(key, "talk.mp4"), recordingLink: "https://video.example.org/secret" });
    expect([await statusOf(app, came, key), await statusOf(app, away, key), await statusOf(app, admin, key)]).toEqual([200, 404, 404]);
    for (const [who, sees] of [[came, true], [away, false], [admin, false]] as const) {
      const page = await app.as(who).get("/members/content");
      expect(page.text).toContain("Private talk");
      expect([page.html.includes(key.replace("content/", "")), page.html.includes("video.example.org/secret")]).toEqual([sees, sees]);
    }
  }));

  test("a file is served as its own type, by its name, and in the part a player asks for", () => inApp(async (app) => {
    const host = await app.member();
    await endedSession(app, host);
    const [video, doc] = [await uploaded(app, host, "Été \"live\".mp4"), await uploaded(app, host, "notes.docx")];
    const url = `/members/content/files/${video.replace("content/", "")}`;
    const whole = await app.as(host).get(url);
    expect([whole.status, whole.html, whole.headers.get("Content-Type"), whole.headers.get("Content-Length")]).toEqual([200, "0123456789", "video/mp4", "10"]);
    expect(whole.headers.get("Content-Disposition")).toMatch(/^inline; filename="_t_ live\.mp4"; filename\*=UTF-8''%C3%89t%C3%A9%20live\.mp4$/);
    const part = async (range: string) => {
      const page = await app.as(host).get(url, { headers: { Range: range } });
      return [page.status, page.html, page.headers.get("Content-Range")];
    };
    expect(await part("bytes=2-4")).toEqual([206, "234", "bytes 2-4/10"]);
    expect(await part("bytes=7-")).toEqual([206, "789", "bytes 7-9/10"]);
    expect(await part("bytes=-3")).toEqual([206, "789", "bytes 7-9/10"]);
    expect((await app.as(host).get(`/members/content/files/${doc.replace("content/", "")}`)).headers.get("Content-Disposition")).toMatch(/^attachment;/);
    expect((await app.as(host).get(`/members/content/files/${crypto.randomUUID()}.html`)).status).toBe(404);
  }));
});

describe("the Content page", () => {
  test("lists sessions that have ended, newest first, and searches titles and hosts", () => inApp(async (app) => {
    const [ada, grace] = [await app.member({ first: "Ada" }), await app.member({ first: "Zélie" })];
    await app.session({ host: ada, title: "Long ago", types: ["practice"], startsAt: new Date(Date.now() - 48 * HOUR) });
    await endedSession(app, grace, "Just now");
    await app.session({ host: ada, title: "To come" });
    await app.session({ host: ada, title: "Unpublished", published: false, startsAt: new Date(Date.now() - 48 * HOUR) });
    const listed = async (query = "") => (await app.as(ada).get(`/members/content${query}`)).data(PAGE).sessions.map((s: { title: string }) => s.title);
    expect(await listed()).toEqual(["Just now", "Long ago"]);
    expect(await listed("?q=zelie")).toEqual(["Just now"]);
    expect(await listed("?type=practice")).toEqual(["Long ago"]);
    expect(await listed("?type=nonsense")).toEqual(["Just now", "Long ago"]);
    expect((await app.as(ada).get("/members/content?q=nothing-like-this")).text).toContain("No sessions that have happened match your search.");
  }));

  test("remembers how far each member got, only in recordings they may open", () => inApp(async (app) => {
    const [host, ada, grace] = [await app.member(), await app.member(), await app.member()];
    const id = await endedSession(app, host);
    const key = await uploaded(app, host, "talk.mp4");
    const save = (who: Person, fields: Record<string, string>) => app.as(who).post("/members/content/progress", { key, position: "30", duration: "60", ...fields });
    expect((await save(ada, {})).status).toBe(404);
    await share(app, host, id, { recordingKinds: "file", recordingFile: file(key, "talk.mp4") });
    const wrong: Record<string, string>[] = [{ position: "-1" }, { position: "soon" }, { duration: "-5" }, { key: "content/nope" }];
    for (const fields of wrong) expect((await save(ada, fields)).status).toBe(400);
    expect((await save(ada, { position: "99" })).actionData).toEqual({ ok: true });
    const progress = async (who: Person) => (await app.as(who).get("/members/content")).data(PAGE).progress;
    expect(await progress(ada)).toEqual({ [key]: { position: 60, duration: 60, finished: false } });
    expect(await progress(grace)).toEqual({});
    await save(ada, { finished: "true" });
    expect((await progress(ada))[key]).toEqual({ position: 30, duration: 60, finished: true });
  }));
});
