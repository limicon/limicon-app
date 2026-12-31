import { afterEach, describe, expect, test, vi } from "vitest";

import { connectTestApp, type TestApp } from "../../test/app";
import type { Person } from "../../test/factories";

const { inApp } = connectTestApp();
afterEach(() => vi.unstubAllGlobals());

const PAGE = "/members/people";
const ROUTE = "routes/members/people";

/** A word nobody else's profile has. */
const rare = () => `zq${crypto.randomUUID().slice(0, 8)}`;
const set = (app: TestApp, who: Person, values: Record<string, unknown>) => app.db`update public.profiles set ${app.db(values)} where id = ${who.id}`;
const open = async (app: TestApp, who: Person, query = "") => {
  const page = await app.as(who).get(`${PAGE}${query}`);
  return { page, data: page.data(ROUTE) };
};
const ids = (people: { id: string }[]) => people.map((p) => p.id).sort();

/** Stands in for Claude, answering each search with `answer`, and keeps what it was sent. */
function fakeClaude(answer: () => Response) {
  const sent: string[] = [];
  vi.stubGlobal("fetch", async (url: string | URL | Request, init?: RequestInit) => {
    expect(String(url instanceof Request ? url.url : url)).toContain("api.anthropic.com");
    sent.push(String(init?.body));
    return answer();
  });
  return sent;
}

const matched = (matches: { memberId: string; percent: number; reason: string }[]) => Response.json({
  id: "msg_1", type: "message", role: "assistant", model: "claude-haiku-5-5", stop_reason: "end_turn", stop_sequence: null,
  content: [{ type: "text", text: JSON.stringify({ matches }) }], usage: { input_tokens: 1, output_tokens: 1 },
});

describe("the directory", () => {
  test("lists current members who list themselves, without anyone's email", () => inApp(async (app) => {
    const [ada, unlisted, former, closed] = [await app.member({ first: "Ada" }), await app.member(), await app.person(), await app.member()];
    await set(app, ada, { show_email: true });
    await set(app, unlisted, { show_in_directory: false });
    await set(app, closed, { deactivated_at: new Date() });
    const { page, data } = await open(app, unlisted);
    const listed = ids(data.members);
    expect(listed).toContain(ada.id);
    for (const who of [unlisted, former, closed]) expect(listed).not.toContain(who.id);
    expect(page.html).not.toContain(ada.email);
  }));

  test("a keyword lists who shares it, in any case, or says nobody does", () => inApp(async (app) => {
    const [ada, grace] = [await app.member(), await app.member()];
    const word = rare();
    await app.db`insert into public.profile_keywords (profile_id, kind, keyword, key, position) values (${grace.id}, 'skill', ${word.toUpperCase()}, ${word}, 0)`;
    const { page, data } = await open(app, ada, `?keyword=${word}`);
    expect(ids(data.members)).toEqual([grace.id]);
    expect(page.text).toContain(`Members with “${word}”`);
    expect((await open(app, ada, `?keyword=${rare()}`)).page.text).toContain("No members match yet.");
  }));
});

describe("who joined since the member last looked", () => {
  /** Moves everyone's tickets, or someone's last look, back in time. */
  const joinedAgo = (app: TestApp, who: Person, ago: string) => app.db`update public.tickets set created_at = now() - ${ago}::interval where profile_id = ${who.id}`;
  const lookedAgo = (app: TestApp, who: Person, ago: string) => app.db`update public.members_page_looks set looked_at = now() - ${ago}::interval where profile_id = ${who.id}`;
  const names = (data: { newcomers: { members: { id: string }[] } | null }, of: Person[]) =>
    data.newcomers!.members.flatMap(({ id }) => of.filter((who) => who.id === id).map((who) => of.indexOf(who)));

  test("lists them newest first, for the whole visit, and starts again at the next", () => inApp(async (app) => {
    const ada = await app.member();
    const people = [await app.member({ first: "Old" }), await app.member({ first: "Mid" }), await app.member({ first: "New" })];
    for (const [i, ago] of ["10 days", "2 days", "1 hour"].entries()) await joinedAgo(app, people[i]!, ago);

    const first = await open(app, ada);
    expect(names(first.data, people)).toEqual([2, 1]);
    expect(first.data.newcomers.members.map((m: { id: string }) => m.id)).not.toContain(ada.id);
    expect(first.page.text).toMatch(/New members.*New Example.*All members/);
    // Coming back from a profile, or sorting, within the hour is the same visit.
    expect(names((await open(app, ada, "?sort=updated")).data, people)).toEqual([2, 1]);

    await lookedAgo(app, ada, "1 day");
    const second = await open(app, ada);
    expect(names(second.data, people)).toEqual([2]);
    expect(second.page.text).toMatch(/Joined since you last looked.*You last looked/);
    expect(names((await open(app, ada)).data, people)).toEqual([2]);

    await lookedAgo(app, ada, "61 minutes");
    await joinedAgo(app, people[2]!, "2 hours");
    const third = await open(app, ada);
    expect(names(third.data, people)).toEqual([]);
    // They're still in the full list.
    expect(ids(third.data.members)).toEqual(expect.arrayContaining(people.map((who) => who.id)));
  }));

  test("leaves out people who don't list themselves, and a search or keyword neither shows it nor counts as looking", () => inApp(async (app) => {
    const [ada, shy] = [await app.member(), await app.member()];
    await set(app, shy, { show_in_directory: false });
    await set(app, ada, { ai_integration: "none" });
    for (const query of ["?q=zq", "?keyword=zq"]) expect((await open(app, ada, query)).data.newcomers).toBeNull();
    expect(await app.db`select 1 from public.members_page_looks where profile_id = ${ada.id}`).toHaveLength(0);
    expect(names((await open(app, ada)).data, [shy])).toEqual([]);
  }));
});

describe("the Filter", () => {
  test("for a member who wants no AI, finds exact words and asks Claude nothing", () => inApp(async (app) => {
    const sent = fakeClaude(() => matched([]));
    app.env.ANTHROPIC_API_KEY = "sk-ant-test";
    const [ada, grace] = [await app.member(), await app.member()];
    const word = rare();
    await set(app, ada, { ai_integration: "none" });
    await set(app, grace, { headline: `Grows ${word} by hand` });
    const { page, data } = await open(app, ada, `?q=${word}+grows`);
    expect(data.search).toMatchObject({ kind: "words", why: "exact", members: [{ id: grace.id }] });
    expect(page.text).toContain("found without AI, as your AI setting asks");
    expect(sent).toEqual([]);
  }));

  test("sends Claude only profiles that let AI read them, and finds the others by their exact words", () => inApp(async (app) => {
    const word = rare();
    const [ada, open1, keepsOut, unlisted] = [await app.member(), await app.member({ first: "Grace" }), await app.member({ first: "Lin" }), await app.member()];
    for (const who of [ada, open1, keepsOut, unlisted]) await set(app, who, { headline: `${word} ${who.id}` });
    await set(app, keepsOut, { ai_integration: "private" });
    await set(app, unlisted, { show_in_directory: false });
    const sent = fakeClaude(() => matched([{ memberId: open1.id, percent: 88, reason: "Knows it well." }, { memberId: keepsOut.id, percent: 99, reason: "Made up." }]));
    app.env.ANTHROPIC_API_KEY = "sk-ant-test";

    const { page, data } = await open(app, ada, `?q=${word}`);
    expect(data.search).toMatchObject({ kind: "matches", matches: [{ id: open1.id, percent: 88 }], withoutAi: [{ id: keepsOut.id }] });
    expect(page.text).toMatch(/Grace Example.*88% match.*Knows it well\..*More members with your exact words.*Lin Example/);
    expect(sent).toHaveLength(1);
    expect(sent[0]).toContain(open1.id);
    for (const who of [ada, keepsOut, unlisted]) expect(sent[0]).not.toContain(who.id);
    expect(sent[0]).not.toContain("@example.org");
  }));

  test("finds exact words, and says so, when Claude can't answer or isn't set up", () => inApp(async (app) => {
    const word = rare();
    const [ada, grace] = [await app.member(), await app.member()];
    await set(app, grace, { headline: word });
    const unset = await open(app, ada, `?q=${word}`);
    expect(unset.data.search).toMatchObject({ kind: "words", why: "unset", members: [{ id: grace.id }] });
    expect(unset.page.text).toContain("AI matching isn’t switched on yet");

    fakeClaude(() => Response.json({ type: "error", error: { type: "invalid_request_error", message: "No" } }, { status: 400 }));
    app.env.ANTHROPIC_API_KEY = "sk-ant-test";
    expect(app.logged).toEqual([]);
    const failed = await open(app, ada, `?q=${word}`);
    expect(failed.data.search).toMatchObject({ kind: "words", why: "failed", members: [{ id: grace.id }] });
    expect(failed.page.text).toContain("AI matching isn’t working right now");
    expect(app.logged.map(([first]) => first)).toContain("Member matching failed");
  }));
});

describe("My matches", () => {
  test("gives a reason instead, and asks no AI service, for a member who keeps AI out or has an empty profile", () => inApp(async (app) => {
    vi.stubGlobal("fetch", async () => expect.fail("asked an AI service"));
    Object.assign(app.env, { ANTHROPIC_API_KEY: "sk-ant-test", WORKERS_AI_TOKEN: "token" });
    const [ada, grace] = [await app.member(), await app.member()];
    await set(app, ada, { ai_integration: "private", headline: "A full profile" });
    for (const [who, status] of [[ada, "opted-out"], [grace, "empty-profile"]] as const) {
      expect((await app.as(who).get(`${PAGE}/matches/data`)).data("routes/members/people-matches-data")).toEqual({ status });
    }
  }));
});
