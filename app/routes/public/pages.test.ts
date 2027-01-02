import { afterEach, describe, expect, test, vi } from "vitest";

import { connectTestApp, ORIGIN, type TestApp } from "../../test/app";

const { inApp } = connectTestApp();

afterEach(() => vi.unstubAllGlobals());

const doc = (text: string) => ({ type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text }] }] });

describe("a page of the website", () => {
  async function addPage(app: TestApp, { published }: { published: boolean }) {
    const slug = `p-${crypto.randomUUID().slice(0, 8)}`;
    const sections = [{ id: "a", type: "text", doc: doc("Bring boots"), background: { kind: "plain" }, effect: "none" }];
    await app.db`
      insert into public.site_pages (slug, title, menu_label, published, sections)
      values (${slug}, ${`Title ${slug}`}, ${`Menu ${slug}`}, ${published}, ${app.db.json(sections)})
    `;
    return slug;
  }

  test("shows to everyone once published, and joins the menu; until then only admins find it", () => inApp(async (app) => {
    const [live, draft] = [await addPage(app, { published: true }), await addPage(app, { published: false })];
    const page = await app.visitor.get(`/${live}`);
    expect(page.text).toContain("Bring boots");
    expect(page.text).toContain(`Menu ${live}`);
    expect(page.text).not.toContain(`Menu ${draft}`);
    for (const who of [null, await app.member()]) expect((await app.as(who).get(`/${draft}`)).status).toBe(404);
    expect((await app.as(await app.helper(["inbox"])).get(`/${draft}`)).text).toContain("Bring boots");
  }));

  test("opens its editor only for the website privilege, and nobody else can save it", () => inApp(async (app) => {
    const slug = await addPage(app, { published: true });
    const others = [null, await app.member(), await app.helper(["inbox"])];
    for (const who of others) {
      expect((await app.as(who).get(`/${slug}?edit=1`)).data("routes/public/page").editing).toBe(false);
      for (const intent of ["", "save-draft", "discard-draft", "save-theme"]) {
        expect((await app.as(who).post(`/${slug}`, { intent, title: "Taken over", slug })).status, intent).toBe(404);
      }
    }
    expect(await app.db`select title from public.site_pages where slug = ${slug}`).toEqual([{ title: `Title ${slug}` }]);
    const editor = await app.helper(["website"]);
    expect((await app.as(editor).get(`/${slug}?edit=1`)).data("routes/public/page").editing).toBe(true);
  }));

  test("an unpublished draft of changes shows only in the editor", () => inApp(async (app) => {
    const slug = await addPage(app, { published: true });
    const editor = await app.helper(["website"]);
    const page = { title: "Better title", slug, menuLabel: "", inMenu: true, published: true, sections: [{ id: "a", type: "text", doc: doc("Bring sandals") }] };
    const saved = await app.as(editor).post(`/${slug}`, { intent: "save-draft", page: JSON.stringify(page) });
    expect(saved.actionData.draftSavedAt).toMatch(/^\d{4}-/);
    expect((await app.visitor.get(`/${slug}`)).text).toContain("Bring boots");
    expect(JSON.stringify((await app.as(editor).get(`/${slug}?edit=1`)).data("routes/public/page").draft)).toContain("Bring sandals");
    expect((await app.as(editor).post(`/${slug}`, { intent: "discard-draft" })).location).toBe(`/${slug}?edit=1`);
    expect((await app.as(editor).get(`/${slug}?edit=1`)).data("routes/public/page").draft).toBeNull();
    expect((await app.as(editor).post(`/${slug}`, { intent: "save-draft", page: "{" })).status).toBe(400);
  }));

  test("has one address: /home is the front page", () => inApp(async (app) => {
    expect((await app.visitor.get("/home")).location).toBe("/");
  }));
});

test("a link to the front page carries the event's teaser, About and image for its preview card", () => inApp(async (app) => {
  const { id } = await app.edition();
  const image = "3f2a1b4c-0000-4000-8000-000000000001.jpg";
  await app.db`update public.editions set name = 'Limicon Next', teaser = 'A month of open space', about = ${app.db.json(doc("Come as you are"))}, image_key = ${image} where id = ${id}`;
  const { html } = await app.visitor.get("/");
  const tag = (property: string) => new RegExp(`<meta property="${property}" content="([^"]*)"`).exec(html)?.[1];
  expect([tag("og:title"), tag("og:description")]).toEqual(["A month of open space", "Come as you are"]);
  expect(tag("og:image")).toMatch(new RegExp(`^https?://[^/]+/media/${image}$`));
  // Anyone's Share pop-up draws the same card.
  const shown = async () => JSON.parse((await app.visitor.get("/api/share")).html);
  expect(await shown()).toMatchObject({ title: "A month of open space", description: "Come as you are", image: `/media/${image}` });
  await app.db`update public.editions set teaser = null, about = null, image_key = null where id = ${id}`;
  expect(await shown()).toMatchObject({ title: "Limicon Next", description: null, image: "/logo-square.png" });
  expect((await app.visitor.get("/")).html).not.toContain('name="description"');
}));

test("the Accessibility page is open to everyone, and members have it in their area too", () => inApp(async (app) => {
  const member = await app.member();
  for (const page of [await app.visitor.get("/accessibility"), await app.as(member).get("/members/accessibility")]) {
    expect(page.status).toBe(200);
    const jumps = [...page.html.matchAll(/href="#([\w-]+)"/g)].map((match) => match[1]);
    expect(jumps).toContain("zoom");
    for (const id of jumps) expect(page.html).toContain(`id="${id}"`);
  }
}));

describe("the home page's Join the Mailing List box", () => {
  test("is for people without a ticket, and is put away while Limicon is on", () => inApp(async (app) => {
    const { id } = await app.edition();
    const offered = async (who: Parameters<TestApp["as"]>[0]) => (await app.as(who).get("/")).data("routes/public/home").signup;
    expect([await offered(null), await offered(await app.person()), await offered(await app.member())]).toEqual([true, true, false]);
    await app.db`update public.editions set starts_on = (now() at time zone 'UTC')::date - 1, ends_on = (now() at time zone 'UTC')::date + 1 where id = ${id}`;
    expect(await offered(null)).toBe(false);
  }));

  test("answers the same whether or not the address was already on the list", () => inApp(async (app) => {
    const email = `list-${crypto.randomUUID()}@example.org`;
    const join = (fields: Record<string, string>) => app.visitor.post("/mailing-list", fields);
    const answers = [await join({ email: email.toUpperCase() }), await join({ email, name: "Ada" }), await join({ email, name: "Eve" })];
    for (const page of answers) expect([page.status, page.actionData]).toEqual([200, { joined: true }]);
    // The first name given stays.
    expect(await app.db`select name, source from public.contacts where email = ${email}`).toEqual([{ name: "Ada", source: "signup" }]);
  }));

  test("refuses what isn't an address, and quietly drops a bot's", () => inApp(async (app) => {
    const refused = await app.visitor.post("/mailing-list", { email: "ada@" });
    expect([refused.status, Object.keys(refused.actionData.errors)]).toEqual([400, ["email"]]);
    const email = `bot-${crypto.randomUUID()}@example.org`;
    expect((await app.visitor.post("/mailing-list", { email, website: "http://spam.example" })).actionData).toEqual({ joined: true });
    expect(await app.db`select 1 from public.contacts where email = ${email}`).toHaveLength(0);
    expect((await app.visitor.get("/mailing-list")).location).toBe("/");
  }));
});

describe("the Contact us form", () => {
  const MESSAGE = { name: "Grace", email: "grace@example.org", subject: "general", message: "Is there parking?" };
  const threads = (app: TestApp, email: string) => app.db`
    select t.topic, m.body from public.inbox_threads t join public.inbox_messages m on m.thread_id = t.id where t.correspondent_email = ${email}
  `;
  const address = () => `contact-${crypto.randomUUID()}@example.org`;

  test("files the message in the team's inbox and emails them, so a reply reaches both", () => inApp(async (app) => {
    const sent: any[] = [];
    vi.stubGlobal("fetch", async (_: string, init: RequestInit) => {
      sent.push(JSON.parse(String(init.body)));
      return Response.json({ ErrorCode: 0, MessageID: "m", Message: "OK" });
    });
    app.env.POSTMARK_SERVER_TOKEN = "token";
    app.env.POSTMARK_INBOUND_ADDRESS = "abc@inbound.example";
    const email = address();
    const ada = await app.member();
    expect((await app.as(ada).post("/contact", { ...MESSAGE, email })).actionData).toEqual({ sent: true });
    expect([...(await threads(app, email))]).toEqual([{ topic: "general", body: expect.stringContaining("Is there parking?") }]);
    const [{ token }] = await app.db<[{ token: string }]>`select reply_token as token from public.inbox_threads where correspondent_email = ${email}`;
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ To: "team@limicon.org", Subject: "Contact Form: General Questions", ReplyTo: `"Grace" <${email}>, abc+${token}@inbound.example` });
    // Someone signed in under another address can't pass for a stranger.
    expect(sent[0].TextBody).toContain(`Signed in as: ${ada.email}`);
  }));

  test("members have it in the Members area too, with their name and email filled in", () => inApp(async (app) => {
    const ada = await app.member();
    app.env.TURNSTILE_SITE_KEY = "site";
    app.env.TURNSTILE_SECRET = "secret";
    const { contact, humanCheckKey, me } = (await app.as(ada).get("/members/people")).data("routes/members/layout");
    expect(contact.member).toEqual({ name: me.name, email: ada.email });
    expect(contact.wording.title).toBe("Contact the Organizing Team");
    expect(humanCheckKey).toBe("site");
  }));

  test("counts as sent when only the inbox or only the email worked", () => inApp(async (app) => {
    const email = address();
    expect((await app.visitor.post("/contact", { ...MESSAGE, email })).actionData).toEqual({ sent: true });
    expect(await threads(app, email)).toHaveLength(1);
    vi.stubGlobal("fetch", async () => Response.json({ ErrorCode: 300, Message: "Down" }, { status: 500 }));
    app.env.POSTMARK_SERVER_TOKEN = "token";
    const { logged } = app;
    expect((await app.visitor.post("/contact", { ...MESSAGE, email })).actionData).toEqual({ sent: true });
    expect(logged.map(([first]) => (first as { message: string }).message)).toEqual(["Contact form email failed"]);
    expect(await threads(app, email)).toHaveLength(2);
  }));

  test("asks anyone writing about a tension whether they'd rather submit an Incident Report, once, without telling who's a member", () => inApp(async (app) => {
    const { email } = await app.member();
    const letter = { ...MESSAGE, subject: "concern", email: email! };
    expect((await app.visitor.post("/contact", letter)).actionData).toEqual({ askIncident: true });
    // The page asks this as soon as they pick the subject, before they write anything.
    for (const other of [email!, address(), ""]) {
      expect((await app.visitor.post("/contact", { intent: "check-member", email: other })).actionData, other).toEqual({ askIncident: true });
    }
    expect((await app.visitor.post("/contact", { ...letter, email: address() })).actionData).toEqual({ askIncident: true });
    // Nothing goes out until they've answered.
    expect(await threads(app, email!)).toHaveLength(0);
    expect((await app.visitor.post("/contact", { ...letter, incident_asked: "1" })).actionData).toEqual({ sent: true });
    expect(await threads(app, email!)).toHaveLength(1);
    // Other subjects just send.
    expect((await app.visitor.post("/contact", { ...letter, subject: "tech" })).actionData).toEqual({ sent: true });
  }));

  test("doesn't ask people who couldn't open the Incident Report form", () => inApp(async (app) => {
    const ada = await app.member();
    const letter = { ...MESSAGE, subject: "concern", email: ada.email! };
    await app.db`insert into public.member_forms (id, shown) values ('incident', false) on conflict (id) do update set shown = false`;
    expect((await app.visitor.post("/contact", letter)).actionData).toEqual({ sent: true });
    await app.db`update public.member_forms set shown = true where id = 'incident'`;
    await app.db`delete from public.tickets where profile_id = ${ada.id}`;
    expect((await app.as(ada).post("/contact", letter)).actionData).toEqual({ sent: true });
  }));

  test("both public forms take three an hour from one connection", () => inApp(async (app) => {
    const from = (ip: string) => ({ headers: { "CF-Connecting-IP": ip } });
    const send = async (ip: string) => (await app.visitor.post("/contact", { ...MESSAGE, email: address() }, from(ip))).status;
    const join = async (ip: string) => (await app.visitor.post("/mailing-list", { email: address() }, from(ip))).status;
    for (const post of [send, join]) {
      expect([await post("203.0.113.5"), await post("203.0.113.5"), await post("203.0.113.5"), await post("203.0.113.5")]).toEqual([200, 200, 200, 429]);
      expect(await post("203.0.113.6")).toBe(200);
    }
  }));

  test("with the human check set up, both public forms need its answer, for that form and this site", () => inApp(async (app) => {
    expect((await app.visitor.get("/faq")).data("routes/public/layout").humanCheckKey).toBeNull();
    app.env.TURNSTILE_SITE_KEY = "site";
    app.env.TURNSTILE_SECRET = "secret";
    expect((await app.visitor.get("/faq")).data("routes/public/layout").humanCheckKey).toBe("site");
    const { logged } = app;
    let answer: object | null = null;
    vi.stubGlobal("fetch", async (url: string) => {
      expect(url).toBe("https://challenges.cloudflare.com/turnstile/v0/siteverify");
      if (!answer) throw new Error("down");
      return Response.json(answer);
    });
    const hostname = new URL(ORIGIN).hostname;
    for (const [path, action] of [["/contact", "contact"], ["/mailing-list", "mailing-list"]] as const) {
      const post = async (token?: string) => (await app.visitor.post(path, { ...MESSAGE, email: address(), ...(token ? { "cf-turnstile-response": token } : {}) })).status;
      answer = { success: true, action, hostname };
      expect([await post(), await post("t")], path).toEqual([403, 200]);
      for (const bad of [{ success: false, action, hostname }, { success: true, action: "other", hostname }, { success: true, action, hostname: "evil.example" }, null]) {
        answer = bad;
        expect(await post("t"), path).toBe(403);
      }
    }
    // The last of each couldn't reach Cloudflare, which is logged.
    expect(logged).toHaveLength(2);
  }));

  test("asks for every field, and quietly drops a bot's", () => inApp(async (app) => {
    const empty = await app.visitor.post("/contact", {});
    expect([empty.status, Object.keys(empty.actionData.errors).sort()]).toEqual([400, ["email", "message", "name", "subject"]]);
    const email = address();
    expect((await app.visitor.post("/contact", { ...MESSAGE, email, website: "x" })).actionData).toEqual({ sent: true });
    expect(await threads(app, email)).toHaveLength(0);
    expect((await app.visitor.get("/contact")).location).toBe("/#contact");
  }));
});

test("the FAQ shows published questions only", () => inApp(async (app) => {
  const run = crypto.randomUUID();
  await app.db`insert into public.faq_entries (question, answer, published) values (${`Shown ${run}`}, 'Yes', true), (${`Hidden ${run}`}, 'No', false)`;
  const page = await app.visitor.get("/faq");
  expect(page.text).toContain(`Shown ${run}`);
  expect(page.text).not.toContain(`Hidden ${run}`);
}));

describe("a policy admins added", () => {
  test("shows once it's written, and built-in ones keep their own addresses", () => inApp(async (app) => {
    const slug = `rules-${crypto.randomUUID().slice(0, 8)}`;
    await app.db`insert into public.site_documents (slug, title) values (${slug}, 'House rules')`;
    expect((await app.visitor.get(`/policies/${slug}`)).status).toBe(404);
    await app.db`update public.site_documents set body = ${app.db.json(doc("No shoes"))}, updated_at = '2026-12-02T03:00:00Z' where slug = ${slug}`;
    const page = await app.visitor.get(`/policies/${slug}`);
    expect(page.text).toContain("No shoes");
    // The day in Toronto, where Limicon is run.
    expect(page.text).toContain("Last updated 1 December 2026");
    expect((await app.visitor.get("/policies/privacy")).location).toBe("/privacy");
    expect((await app.visitor.get("/policies/nope")).status).toBe(404);
  }));
});

test("the members-only page says why it's closed, by whose choice, and lets members through", () => inApp(async (app) => {
  const { year } = await app.edition();
  const [byTeam, bySelf] = [await app.member(), await app.member()];
  await app.db`update public.profiles set deactivated_at = now() where id = ${byTeam.id}`;
  await app.db`update public.profiles set deactivated_at = now(), deactivated_by = id where id = ${bySelf.id}`;
  const text = async (who: Parameters<TestApp["as"]>[0]) => (await app.as(who).get("/members-only")).text;
  expect(await text(null)).toContain("Already have a ticket? Sign in");
  const account = await text(await app.person());
  expect(account).toContain(`You need a Limicon ${year} ticket`);
  expect(account).not.toContain("Already have a ticket?");
  expect(await text(byTeam)).toContain("The Organizing Team has deactivated this account");
  expect(await text(bySelf)).toContain("You deactivated this account");
  expect((await app.as(await app.member()).get("/members-only")).location).toBe("/members");
}));
