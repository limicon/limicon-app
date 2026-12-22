import { describe, expect, test } from "vitest";

import { connectTestApp, type TestApp } from "../../test/app";
import type { Person } from "../../test/factories";

const { inApp } = connectTestApp();

const HOUR = 3600_000;
const LIST = "routes/members/feedback";
const FORM = "routes/members/feedback-form";
const VIEW = "routes/members/feedback-view";

/** A session that ended two hours ago. */
const endedSession = (app: TestApp, host: Person, coHosts: Person[] = []) =>
  app.session({ host, coHosts, title: "Over now", startsAt: new Date(Date.now() - 3 * HOUR) });
const ogg = (size = 32) => {
  const bytes = new Uint8Array(size);
  bytes.set(new TextEncoder().encode("OggS"));
  return new File([bytes], "note.ogg", { type: "text/html" });
};
const upload = async (app: TestApp, who: Person): Promise<string> => (await app.as(who).post("/members/feedback/voice", { file: ogg() })).actionData.key;
const hostAnswers = { intent: "submit", experience: "fun", hadTensions: "no" };

describe("the forms after a session", () => {
  test("go to its hosts and to the people who RSVPed, each their own kind", () => inApp(async (app) => {
    const [host, going, waiting] = [await app.member(), await app.member(), await app.member()];
    const id = await endedSession(app, host);
    await app.rsvp(going, id);
    await app.rsvp(waiting, id, "waitlisted");
    const owed = async (who: Person, kind: string) => (await app.as(who).get(`/members/feedback/${kind}`)).data(LIST).sessions.length;
    expect([await owed(host, "host"), await owed(host, "content"), await owed(host, "harvest")]).toEqual([1, 1, 0]);
    expect([await owed(going, "host"), await owed(going, "content"), await owed(going, "harvest")]).toEqual([0, 0, 1]);
    expect(await owed(waiting, "harvest")).toBe(0);
  }));

  test("can't be opened or sent by someone they aren't for, or before the session ends", () => inApp(async (app) => {
    const [host, member] = [await app.member(), await app.member()];
    const [over, ahead] = [await endedSession(app, host), await app.session({ host })];
    const refused: [Person, string][] = [
      [member, `host/${over}`], [member, `content/${over}`], [host, `harvest/${over}`],
      [host, `host/${ahead}`], [member, `harvest/${ahead}`], [host, "host/nonsense"], [host, `nonsense/${over}`],
    ];
    for (const [who, path] of refused) {
      expect([path, (await app.as(who).get(`/members/feedback/${path}`)).status]).toEqual([path, 404]);
      expect([path, (await app.as(who).post(`/members/feedback/${path}`, { ...hostAnswers, takeaway: "Sneaky" })).status]).toEqual([path, 404]);
    }
    expect((await app.db`select 1 from public.host_feedback where session_id = ${over} union all select 1 from public.session_harvests where session_id = ${over}`).length).toBe(0);
    expect((await app.as(host).get("/members/feedback/nonsense")).status).toBe(404);
  }));

  test("a harvest is sent, shown back to its sender alone, and changed", () => inApp(async (app) => {
    const [host, going, other] = [await app.member(), await app.member(), await app.member()];
    const id = await endedSession(app, host);
    const path = `/members/feedback/harvest/${id}`;
    // Not sent yet, so there's nothing to view.
    expect((await app.as(going).get(`${path}/view`)).location).toBe(path);
    const sent = await app.as(going).post(path, { intent: "submit", takeaway: "Slow <down>", oneWord: "Warm" });
    expect(sent.location).toBe("/members/feedback/harvest?sent=1");
    expect((await app.as(going).get(sent.location!)).text).toContain("Thank you. Your form is submitted.");
    expect((await app.as(going).get(`${path}/view`)).text).toContain("Slow <down>");
    expect((await app.as(other).get(`${path}/view`)).location).toBe(path);
    expect((await app.as(other).get(path)).data(FORM).harvest).toBeNull();
    expect((await app.as(host).get(`${path}/view`)).status).toBe(404);

    await app.as(going).post(path, { intent: "submit", takeaway: "Rest" });
    expect((await app.as(going).get(`${path}/view`)).data(VIEW).harvest).toMatchObject({ takeaway: "Rest", oneWord: null });
  }));

  test("co-hosts each send their own, and don't see each other's", () => inApp(async (app) => {
    const [host, coHost] = [await app.member(), await app.member()];
    const id = await endedSession(app, host, [coHost]);
    const path = `/members/feedback/host/${id}`;
    await app.as(host).post(path, { ...hostAnswers, howItWent: "The host's words" });
    expect((await app.as(coHost).get(path)).data(FORM)).toMatchObject({ submitted: false, host: null });
    expect((await app.as(coHost).get("/members/feedback/host")).text).toContain("Complete the form");
    await app.as(coHost).post(path, { ...hostAnswers, howItWent: "The co-host's words" });
    expect((await app.as(host).get(`${path}/view`)).data(VIEW).host.howItWent).toBe("The host's words");
  }));

  test("host feedback names what's missing, and asking for support alerts the team once however often it's edited", () => inApp(async (app) => {
    const host = await app.member();
    const id = await endedSession(app, host);
    const path = `/members/feedback/host/${id}`;
    const alerts = async () => (await app.db`select 1 from public.email_outbox where automation = 'tension_alert' and session_id = ${id}`).length;
    expect((await app.as(host).post(path, { intent: "submit", participantCount: "many" })).actionData.errors).toEqual({
      participantCount: "Enter a whole number, such as 12.", experience: "Choose at least one.", hadTensions: "Choose Yes or No.",
    });
    await app.as(host).post(path, hostAnswers);
    expect(await alerts()).toBe(0);
    const tense = { intent: "submit", experience: "fun", hadTensions: "yes", tensionsOtherOn: true, tensionsOther: "Shouting", wantsSupport: "yes" };
    expect((await app.as(host).post(path, tense)).location).toBe("/members/feedback/host?sent=1");
    await app.as(host).post(path, { ...tense, tensionsDescription: "More detail" });
    expect(await alerts()).toBe(1);
  }));
});

describe("drafts", () => {
  test("keep an unfinished form, unsent, until it's submitted", () => inApp(async (app) => {
    const host = await app.member();
    const id = await endedSession(app, host);
    const path = `/members/feedback/host/${id}`;
    const saved = await app.as(host).post(path, { intent: "draft", howItWent: "Half a thought" });
    expect(saved.location).toBe("/members/feedback/host?draft=1");
    const list = await app.as(host).get(saved.location!);
    expect(list.text).toContain("Continue your draft");
    expect((await app.as(host).get(path)).data(FORM)).toMatchObject({ draft: true, submitted: false, host: { howItWent: "Half a thought", hadTensions: null } });
    expect((await app.as(host).get(`${path}/view`)).location).toBe(path);

    await app.as(host).post(path, { ...hostAnswers, howItWent: "A whole one" });
    expect((await app.as(host).get(path)).data(FORM)).toMatchObject({ draft: false, submitted: true, host: { howItWent: "A whole one" } });
    // Another tab, still open on the unsent form, can't turn it back into a draft.
    const late = await app.as(host).post(path, { intent: "draft", howItWent: "Older words" });
    expect(late.actionData.errors.form).toContain("already submitted");
    expect((await app.as(host).get(path)).data(FORM).host.howItWent).toBe("A whole one");
  }));

  test("a question admins made required is needed to submit, not to save a draft", () => inApp(async (app) => {
    const [host, going] = [await app.member(), await app.member()];
    const id = await endedSession(app, host);
    const path = `/members/feedback/harvest/${id}`;
    const additions = {
      hidden: [], required: { takeaway: true },
      slots: { harvest: { questions: [{ id: "again1", kind: "one", label: "Come again?", help: "", required: true, options: [{ key: "yes001", label: "Yes" }] }], sections: [] } },
    };
    await app.db`
      insert into public.member_forms (id, additions) values ('harvest', ${app.db.json(additions)})
      on conflict (id) do update set additions = excluded.additions, shown = true`;
    expect((await app.as(going).post(path, { intent: "draft", oneWord: "Warm" })).location).toContain("draft=1");
    expect((await app.as(going).post(path, { intent: "submit", oneWord: "Warm" })).actionData.errors).toEqual({
      takeaway: "Answer this question.", "added.again1": "Choose one.",
    });
    expect((await app.as(going).post(path, { intent: "submit", takeaway: "Yes", "added.again1": "yes001" })).location).toContain("sent=1");
    expect((await app.as(going).get(`${path}/view`)).text).toContain("Come again?");
  }));

  test("a form admins hid can't be opened or sent, while what was sent stays readable", () => inApp(async (app) => {
    const [host, going, late] = [await app.member(), await app.member(), await app.member()];
    const id = await endedSession(app, host);
    const path = `/members/feedback/harvest/${id}`;
    await app.as(going).post(path, { intent: "submit", takeaway: "Before" });
    await app.db`
      insert into public.member_forms (id, shown) values ('harvest', false)
      on conflict (id) do update set shown = false`;
    for (const page of [await app.as(late).get(path), await app.as(late).post(path, { intent: "submit", takeaway: "After" }), await app.as(late).get("/members/feedback/harvest")]) {
      expect(page.location).toBe("/members?closed=harvest");
    }
    expect((await app.db`select takeaway from public.session_harvests where session_id = ${id}`).map((row) => row.takeaway)).toEqual(["Before"]);
    expect((await app.as(going).get(`${path}/view`)).text).toContain("Before");
    expect((await app.as(late).get(`/members/schedule/${id}`)).html).not.toContain(path);
  }));
});

describe("voice notes", () => {
  test("take only a recording, told by its bytes and not its name", () => inApp(async (app) => {
    const ada = await app.member();
    const post = (file?: File) => app.as(ada).post("/members/feedback/voice", { file });
    expect((await post(new File(["<script>alert(1)</script>"], "note.mp3", { type: "audio/mpeg" }))).status).toBe(400);
    expect((await post(new File([], "note.mp3", { type: "audio/mpeg" }))).actionData.error).toContain("empty");
    expect((await post()).status).toBe(400);
    expect((await app.as(ada).post("/members/feedback/voice", { file: "text" })).status).toBe(400);
    expect((await app.as(ada).post("/members/feedback/voice", { file: ogg() }, { headers: { "Content-Length": String(26 * 1024 * 1024) } })).status).toBe(413);
    expect(app.media.files.size).toBe(0);
    expect((await app.as(ada).send("/members/feedback/voice", { method: "PUT", body: "x" })).status).toBe(405);
  }));

  test("play only to whoever recorded them and to admins, never as the type the uploader claimed", () => inApp(async (app) => {
    const [ada, grace, bookkeeper, admin] = [await app.member(), await app.member(), await app.helper(["orders"]), await app.admin()];
    const url = `/members/feedback/${await upload(app, ada)}`;
    const play = async (who: Person) => (await app.as(who).get(url)).status;
    expect([await play(ada), await play(admin), await play(grace), await play(bookkeeper)]).toEqual([200, 200, 404, 404]);
    const { headers } = await app.as(ada).get(url);
    expect(headers.get("Content-Type")).toBe("audio/ogg");
    expect(headers.get("Content-Security-Policy")).toContain("sandbox");
    for (const key of [`${crypto.randomUUID()}.ogg`, "nonsense.html"]) {
      expect((await app.as(admin).get(`/members/feedback/voice/${key}`)).status).toBe(404);
    }
  }));

  test("someone else's can't be attached, but your own stays on the form when it's edited", () => inApp(async (app) => {
    const [host, ada, grace] = [await app.member(), await app.member(), await app.member()];
    const id = await endedSession(app, host, [ada]);
    const graces = await upload(app, grace);
    for (const [who, kind, answers] of [[host, "host", hostAnswers], [grace, "harvest", {}]] as const) {
      const theirs = await upload(app, ada);
      const path = `/members/feedback/${kind}/${id}`;
      for (const intent of ["draft", "submit"]) {
        const stolen = await app.as(who).post(path, { ...answers, intent, voiceNote: theirs });
        expect(stolen.actionData).toEqual({ errors: { voiceNote: "That voice note didn't upload. Record it again." } });
      }
    }
    const path = `/members/feedback/harvest/${id}`;
    await app.as(grace).post(path, { intent: "submit", voiceNote: graces });
    // Storage no longer has it, yet the form it's already on can still be edited.
    app.media.files.delete(graces);
    expect((await app.as(grace).post(path, { intent: "submit", takeaway: "Added later", voiceNote: graces })).location).toContain("sent=1");
    expect((await app.as(grace).get(path)).data(FORM).harvest).toMatchObject({ takeaway: "Added later", voiceNoteKey: graces });
  }));
});
