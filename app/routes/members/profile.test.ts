import { describe, expect, test } from "vitest";

import { connectTestApp, type TestApp } from "../../test/app";
import type { Person } from "../../test/factories";

const { inApp } = connectTestApp();

const EDIT = "/members/profile";
const VIEW = "routes/members/profile";
/** The first bytes of an MP3, then enough to ask for a part of. */
const song = (name = "song.mp3") => new File([new Uint8Array([0x49, 0x44, 0x33, ...Array.from({ length: 17 }, (_, i) => i)])], name, { type: "audio/mpeg" });

const set = (app: TestApp, who: Person, values: Record<string, unknown>) => app.db`update public.profiles set ${app.db(values)} where id = ${who.id}`;
const view = (app: TestApp, viewer: Person, who: Person) => app.as(viewer).get(`/members/people/${who.id}`);
const upload = async (app: TestApp, who: Person): Promise<string> => (await app.as(who).post("/members/music", { file: song() })).actionData.key;
const play = (app: TestApp, who: Person, key: string, headers?: Record<string, string>) => app.as(who).get(`/members/${key}`, { headers });

describe("a member's profile", () => {
  test("shows the email, RSVPs and activity only of someone who chose to", () => inApp(async (app) => {
    const [ada, grace] = [await app.member({ first: "Ada" }), await app.member()];
    const session = await app.session({ host: grace, title: "Night walk" });
    await app.rsvp(ada, session);
    await app.db`insert into public.community_posts (author_id, body) values (${ada.id}, 'Hello from Ada')`;
    const seen = async () => {
      const { html, text } = await view(app, grace, ada);
      return { email: html.includes(ada.email), rsvps: html.includes("Night walk"), activity: html.includes("Hello from Ada"), heading: text.includes("Recent activity") };
    };
    await set(app, ada, { show_email: false, show_rsvps: false, show_activity: false });
    expect(await seen()).toEqual({ email: false, rsvps: false, activity: false, heading: false });
    await set(app, ada, { show_email: true, show_rsvps: true, show_activity: true });
    expect(await seen()).toEqual({ email: true, rsvps: true, activity: true, heading: true });
  }));

  test("isn't found once they aren't a member, or for an address that isn't one", () => inApp(async (app) => {
    const [ada, former, closed] = [await app.member(), await app.person(), await app.member()];
    await set(app, closed, { deactivated_at: new Date() });
    for (const path of [former.id, closed.id, crypto.randomUUID(), "ada", "-".repeat(36)]) expect((await app.as(ada).get(`/members/people/${path}`)).status).toBe(404);
  }));

  test("offers Message unless they turned it off or it's one's own", () => inApp(async (app) => {
    const [ada, grace] = [await app.member(), await app.member()];
    const link = `href="/members/chats/${ada.id}"`;
    expect((await view(app, grace, ada)).html).toContain(link);
    await set(app, ada, { allow_messages: false });
    expect((await view(app, grace, ada)).html).not.toContain(link);
    const own = await view(app, ada, ada);
    expect(own.text).toContain("Edit your profile");
    expect(own.html).not.toContain(link);
  }));

  test("dates activity in the viewer's time zone", () => inApp(async (app) => {
    const [ada, grace] = [await app.member(), await app.member()];
    await set(app, ada, { show_activity: true });
    await app.db`insert into public.community_posts (author_id, body, created_at) values (${ada.id}, 'Late night', '2026-03-10T03:00:00Z')`;
    const dated = async (zone: string) => {
      await set(app, grace, { time_zone: zone });
      return (await view(app, grace, ada)).text;
    };
    expect(await dated("America/Toronto")).toContain("Mar 9, 2026");
    expect(await dated("Europe/London")).toContain("Mar 10, 2026");
  }));
});

describe("editing one's profile", () => {
  test("saves it and opens it, and changes nobody else's", () => inApp(async (app) => {
    const [ada, grace] = [await app.member({ first: "Ada" }), await app.member({ first: "Grace" })];
    const saved = await app.as(ada).post(EDIT, {
      id: grace.id, userId: grace.id, firstName: "Augusta", lastName: "King", headline: "Counts things", title: ["Countess", ""], skill: ["Maths, Maths", "Poetry"],
      linkPlatform: ["website"], linkValue: ["https://ada.example"], projectKeywords: ["Engines"], projectDescription: ["Notes on one"], showEmail: true,
    });
    expect(saved.location).toBe(`/members/people/${ada.id}`);
    const page = await view(app, grace, ada);
    expect(page.data(VIEW).profile).toMatchObject({
      name: "Augusta King", headline: "Counts things", titles: ["Countess"], email: ada.email, showActivity: false,
      skills: [{ keyword: "Maths" }, { keyword: "Poetry" }], links: [{ platform: "website", value: "https://ada.example" }], projects: [{ keywords: "Engines" }],
    });
    expect(page.html).toContain('href="https://ada.example/"');
    expect((await view(app, ada, grace)).data(VIEW).profile.name).toBe("Grace Example");
  }));

  test("marks what needs a change, and saves none of it", () => inApp(async (app) => {
    const ada = await app.member({ first: "Ada" });
    const page = await app.as(ada).post(EDIT, { firstName: "", headline: "New headline", avatarKey: "https://elsewhere.example/me.png", linkPlatform: ["website"], linkValue: ["javascript:alert(1)"] });
    expect(page.status).toBe(400);
    expect(page.actionData.errors).toEqual({
      firstName: "Enter your first name.", avatarKey: "Upload the picture again.", "link-0": "Enter a full web address, such as https://example.com.",
    });
    expect(page.text).toContain("Some fields need a change.");
    expect(await app.db`select first_name, headline from public.profiles where id = ${ada.id}`).toEqual([{ first_name: "Ada", headline: null }]);
  }));
});

describe("setting up a profile while registering", () => {
  const step = async (app: TestApp, who: Person) => (await app.db`select welcome_step from public.registrations where profile_id = ${who.id}`)[0]!.welcome_step;
  async function registering(app: TestApp, first: string) {
    const who = await app.member({ first });
    await app.db`update public.registrations set welcome_step = 'profile' where profile_id = ${who.id}`;
    return who;
  }

  test("every Members page leads there until it's saved, then the tour starts", () => inApp(async (app) => {
    const ada = await registering(app, "Ada");
    for (const path of ["/members", "/members/community", "/members/updates"]) expect((await app.as(ada).get(path)).location).toBe(EDIT);
    expect((await app.as(ada).get(EDIT)).text).toContain("Set up your profile");
    expect((await app.as(ada).post(EDIT, { firstName: "" })).status).toBe(400);
    expect(await step(app, ada)).toBe("profile");
    expect((await app.as(ada).post(EDIT, { firstName: "Ada" })).location).toBe("/members?arrived");
    expect(await step(app, ada)).toBe("tour");
  }));

  test("someone returning may skip it, and someone new may not", () => inApp(async (app) => {
    const [ada, grace] = [await registering(app, "Ada"), await registering(app, "Grace")];
    await set(app, grace, { headline: "Back again" });
    expect((await app.as(ada).post(EDIT, { intent: "skip" })).location).toBe("/members");
    expect(await step(app, ada)).toBe("profile");
    expect((await app.as(grace).get(EDIT)).text).toContain("Welcome back! Is your profile up to date?");
    expect((await app.as(grace).post(EDIT, { intent: "skip" })).location).toBe("/members?arrived");
    expect(await step(app, grace)).toBe("tour");
  }));

  test("skipping later changes nothing", () => inApp(async (app) => {
    const ada = await app.member();
    expect((await app.as(ada).post(EDIT, { intent: "skip" })).location).toBe("/members");
    expect(await step(app, ada)).toBe("done");
  }));
});

describe("the song on a profile", () => {
  test("only its uploader plays it until it's on their profile, and nobody else can take it for theirs", () => inApp(async (app) => {
    const [ada, grace] = [await app.member(), await app.member()];
    const key = await upload(app, ada);
    expect((await play(app, ada, key)).status).toBe(200);
    expect((await play(app, grace, key)).status).toBe(404);
    const taken = await app.as(grace).post(EDIT, { firstName: "Grace", musicKey: key });
    expect([taken.status, taken.actionData.errors]).toEqual([400, { musicKey: "Upload the song again." }]);

    await app.as(ada).post(EDIT, { firstName: "Ada", musicKey: key });
    const playing = await play(app, grace, key);
    expect([playing.status, playing.headers.get("Content-Type"), playing.bytes.length]).toEqual([200, "audio/mpeg", 20]);
  }));

  test("a replaced song is deleted, and stays when the profile is saved without changing it", () => inApp(async (app) => {
    const ada = await app.member();
    const [first, second] = [await upload(app, ada), await upload(app, ada)];
    for (const musicKey of [first, first]) await app.as(ada).post(EDIT, { firstName: "Ada", musicKey });
    expect([...app.media.files.keys()]).toEqual([first, second]);
    await app.as(ada).post(EDIT, { firstName: "", musicKey: second });
    expect(app.media.files.has(first)).toBe(true);
    await app.as(ada).post(EDIT, { firstName: "Ada", musicKey: second });
    expect([...app.media.files.keys()]).toEqual([second]);
    await app.as(ada).post(EDIT, { firstName: "Ada" });
    expect(app.media.files.size).toBe(0);
  }));

  test("plays from the part a browser asks for", () => inApp(async (app) => {
    const ada = await app.member();
    const key = await upload(app, ada);
    const part = await play(app, ada, key, { Range: "bytes=3-6" });
    expect([part.status, part.headers.get("Content-Range"), part.headers.get("Content-Length"), [...part.bytes]]).toEqual([206, "bytes 3-6/20", "4", [0, 1, 2, 3]]);
    const past = await play(app, ada, key, { Range: "bytes=20-" });
    expect([past.status, past.headers.get("Content-Range")]).toEqual([416, "bytes */20"]);
  }));

  test("an upload has to be a song a browser plays, and not too big", () => inApp(async (app) => {
    const ada = await app.member();
    const cases = [
      [{}, 400, "Choose a song."],
      [{ file: new File([], "empty.mp3") }, 400, "Choose a song."],
      [{ file: new File(["not really"], "song.mp3", { type: "audio/mpeg" }) }, 400, "That file isn't a song we can play. Use an MP3, M4A or WAV file."],
      [{ file: new File(["OggS and more"], "song.ogg") }, 400, "That file isn't a song we can play. Use an MP3, M4A or WAV file."],
    ] as const;
    for (const [fields, status, error] of cases) {
      const page = await app.as(ada).post("/members/music", fields);
      expect([page.status, page.actionData]).toEqual([status, { error }]);
    }
    const huge = await app.as(ada).post("/members/music", { file: song() }, { headers: { "Content-Length": String(11 * 1024 * 1024) } });
    expect(huge.status).toBe(413);
    expect(app.media.files.size).toBe(0);
    for (const key of ["music/song.mp3", `music/${crypto.randomUUID()}.mp3`]) expect((await play(app, ada, key)).status).toBe(404);
  }));
});
