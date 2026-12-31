import { afterEach, describe, expect, test, vi } from "vitest";

import { connectTestApp, ORIGIN, type Page, type TestApp } from "../test/app";
import type { Person } from "../test/factories";

const { inApp } = connectTestApp();

afterEach(() => vi.unstubAllGlobals());

const SESSION = "11111111-1111-4111-8111-111111111111";
const JOIN = `/members/schedule/${SESSION}/join`;
/** The cookies a page set, as a browser would send them back; ones it cleared are left out. */
const cookiesFrom = (page: Page) =>
  page.headers.getSetCookie().filter((c) => !c.includes("Max-Age=0")).map((c) => c.split(";")[0]).join("; ");

describe("signing in", () => {
  test("emails a link that comes back to the page someone was on their way to", () => inApp(async (app) => {
    const opened = await app.visitor.get(`/sign-in?join=${SESSION}`);
    expect(opened.text).toContain("Sign in to join your session");
    const sent = await app.visitor.post("/sign-in", { email: " Ada@Example.org" }, { cookie: cookiesFrom(opened) });
    expect(sent.text).toContain("We sent a sign-in link to ada@example.org");
    expect(app.auth.signInWithOtp).toHaveBeenCalledWith({ email: "ada@example.org", options: { emailRedirectTo: `${ORIGIN}/auth/callback?next=${JOIN}` } });
  }));

  test("comes back to the Incident Report form, or goes straight there when signed in", () => inApp(async (app) => {
    const opened = await app.visitor.get("/sign-in?incident");
    expect(opened.text).toContain("Sign in to open the Incident Report form");
    await app.visitor.post("/sign-in", { email: "ada@example.org" }, { cookie: cookiesFrom(opened) });
    expect(app.auth.signInWithOtp).toHaveBeenCalledWith({ email: "ada@example.org", options: { emailRedirectTo: `${ORIGIN}/auth/callback?next=/members/incident` } });
    expect((await app.as(await app.member()).get("/sign-in?incident")).location).toBe("/members/incident");
  }));

  test("the phone app opens the console for a role, the Members area for a ticket, and sign-in comes back to it", () => inApp(async (app) => {
    expect((await app.visitor.get("/app")).location).toBe("/sign-in?app");
    const opened = await app.visitor.get("/sign-in?app");
    await app.visitor.post("/sign-in", { email: "ada@example.org" }, { cookie: cookiesFrom(opened) });
    expect(app.auth.signInWithOtp).toHaveBeenCalledWith({ email: "ada@example.org", options: { emailRedirectTo: `${ORIGIN}/auth/callback?next=/app` } });
    const [admin, member, account] = [await app.admin(), await app.member(), await app.person()];
    expect((await app.as(admin).get("/sign-in?app")).location).toBe("/app");
    expect((await app.as(admin).get("/app")).location).toBe("/admin");
    expect((await app.as(member).get("/app")).location).toBe("/members");
    expect((await app.as(account).get("/app")).location).toBe("/tickets");
  }));

  test("the emailed code signs in where it's typed, and a wrong one asks again", () => inApp(async (app) => {
    const ada = await app.member();
    const cookie = cookiesFrom(await app.visitor.get("/sign-in?app"));
    const type = (code: string) => app.visitor.post("/sign-in", { intent: "code", email: ada.email, code }, { cookie });
    expect((await type("12345")).status).toBe(400);
    expect(app.auth.verifyOtp).not.toHaveBeenCalled();
    app.auth.verifyOtp.mockResolvedValueOnce({ data: { user: null }, error: new Error("expired") });
    const wrong = await type("123456");
    expect(wrong.status).toBe(400);
    expect(wrong.text).toContain("That code didn't work.");
    app.auth.verifyOtp.mockResolvedValueOnce({ data: { user: { id: ada.id } }, error: null });
    expect((await type("123 456")).location).toBe("/app");
    expect(app.auth.verifyOtp).toHaveBeenLastCalledWith({ email: ada.email, token: "123456", type: "email" });
  }));

  test("asks again for an address that can't be one, and says when the email couldn't be sent", () => inApp(async (app) => {
    for (const email of ["", "ada", "ada@example", "a b@example.org"]) {
      const page = await app.visitor.post("/sign-in", { email });
      expect([page.status, page.actionData.error], email).toEqual([400, "Enter a valid email address."]);
    }
    expect(app.auth.signInWithOtp).not.toHaveBeenCalled();
    app.auth.signInWithOtp.mockResolvedValueOnce({ error: new Error("rate limited") });
    const page = await app.visitor.post("/sign-in", { email: "ada@example.org" });
    expect([page.status, page.actionData.sentTo]).toEqual([502, null]);
    expect(page.text).toContain("Wait a minute and try again");
  }));

  test("stops sending emails to an address, and taking its codes, after so many in an hour", () => inApp(async (app) => {
    const ada = await app.member();
    const statuses = async (fields: Record<string, string>, times: number) => {
      const all: number[] = [];
      for (let n = 0; n < times; n++) all.push((await app.visitor.post("/sign-in", fields)).status);
      return all;
    };
    expect(await statuses({ email: ada.email! }, 7)).toEqual([...Array(6).fill(200), 429]);
    expect(app.auth.signInWithOtp).toHaveBeenCalledTimes(6);
    app.auth.verifyOtp.mockResolvedValue({ data: { user: null }, error: new Error("wrong") });
    expect(await statuses({ intent: "code", email: ada.email!, code: "123456" }, 11)).toEqual([...Array(10).fill(400), 429]);
    expect(app.auth.verifyOtp).toHaveBeenCalledTimes(10);
  }));

  test("with Google goes to Google and back to the callback, or says it isn't available", () => inApp(async (app) => {
    expect((await app.visitor.post("/sign-in", { intent: "google" })).location).toBe("https://accounts.google.com/start");
    expect(app.auth.signInWithOAuth).toHaveBeenCalledWith({ provider: "google", options: { redirectTo: `${ORIGIN}/auth/callback` } });
    app.auth.signInWithOAuth.mockResolvedValueOnce({ data: { url: null }, error: null });
    expect((await app.visitor.post("/sign-in", { intent: "google" })).status).toBe(503);
  }));

  test("already signed in goes straight on, to the session or where the account belongs", () => inApp(async (app) => {
    const [member, account, deactivated] = [await app.member(), await app.person(), await app.member()];
    await app.db`update public.profiles set deactivated_at = now() where id = ${deactivated.id}`;
    expect((await app.as(member).get(`/sign-in?join=${SESSION}`)).location).toBe(JOIN);
    expect((await app.as(member).get("/sign-in?join=//evil.example")).location).toBe("/members");
    expect((await app.as(account).get("/sign-in")).location).toBe("/tickets");
    expect((await app.as(deactivated).get("/sign-in")).location).toBe("/members-only");
  }));
});

describe("a session made with a password", () => {
  test("counts as signed out", () => inApp(async (app) => {
    const ada = await app.member();
    app.auth.getClaims.mockResolvedValueOnce({ data: { claims: { sub: ada.id, email: ada.email, session_id: ada.sessionId, amr: [{ method: "password", timestamp: 1 }] } }, error: null } as never);
    expect((await app.as(ada).get("/members")).location).toBe("/members-only");
    expect((await app.as(ada).get("/members")).status).toBe(200);
  }));
});

describe("an emailed link", () => {
  test("opened by a mail scanner spends nothing; posting it signs in, once", () => inApp(async (app) => {
    const ada = await app.member();
    const page = await app.visitor.get(`/auth/callback?token_hash=abc&type=email&next=${encodeURIComponent(JOIN)}`);
    expect(page.status).toBe(200);
    expect(page.headers.get("Cache-Control")).toBe("no-store");
    expect(page.html).toContain('name="token_hash" value="abc"');
    expect(app.auth.verifyOtp).not.toHaveBeenCalled();

    app.auth.verifyOtp.mockResolvedValueOnce({ data: { user: { id: ada.id } }, error: null });
    const signedIn = await app.visitor.post("/auth/callback", { token_hash: "abc", next: JOIN });
    expect([signedIn.status, signedIn.location]).toEqual([303, JOIN]);
    expect(app.auth.verifyOtp).toHaveBeenCalledWith({ token_hash: "abc", type: "email" });
    expect(signedIn.headers.getSetCookie().every((c) => c.includes("Max-Age=0"))).toBe(true);

    app.auth.verifyOtp.mockResolvedValueOnce({ data: { user: null }, error: new Error("otp_expired") });
    expect((await app.visitor.post("/auth/callback", { token_hash: "abc", next: JOIN })).location).toBe("/sign-in?error=link");
    expect((await app.visitor.get("/sign-in?error=link")).text).toContain("That sign-in link didn't work");
  }));

  test("opened in a browser that didn't ask for it, waits for a click and says whose account it is", () => inApp(async (app) => {
    const [ada, bo] = [await app.member(), await app.member()];
    await app.db`insert into auth.one_time_tokens (id, user_id, token_type, token_hash, relates_to) values (gen_random_uuid(), ${ada.id}, 'recovery_token', 'adas-link', ${ada.email})`;
    const asked = async (who: Person) => cookiesFrom(await app.visitor.post("/sign-in", { email: who.email! }));
    const open = async (cookie?: string, token = "adas-link") => (await app.visitor.get(`/auth/callback?token_hash=${token}&type=email`, { cookie })).text;
    expect(await open(await asked(ada))).toContain("Signing you in");
    for (const cookie of [undefined, await asked(bo)]) {
      const page = await open(cookie);
      expect(page).toContain("Is This You?");
      expect(page).toContain(ada.email);
    }
    // A spent link goes straight on to be refused.
    expect(await open(undefined, "unknown")).toContain("Signing you in");
  }));

  test("lands each account where it belongs, and never on another site", () => inApp(async (app) => {
    const [member, account] = [await app.member(), await app.person()];
    const land = async (who: Person, next: string, cookie?: string) => {
      app.auth.verifyOtp.mockResolvedValueOnce({ data: { user: { id: who.id } }, error: null });
      return (await app.visitor.post("/auth/callback", { token_hash: "abc", next }, { cookie })).location;
    };
    expect([await land(member, ""), await land(account, "")]).toEqual(["/members", "/tickets"]);
    for (const next of ["https://evil.example/", "//evil.example", "/\\evil.example", "/admin", `${JOIN}/../../../..//evil.example`]) {
      expect(await land(member, next), next).toBe("/members");
    }
    expect(await land(member, "", "liminal_return=https%3A%2F%2Fevil.example")).toBe("/members");
    expect(await land(account, "", "liminal_return=%2Fliminal%2Fabout")).toBe("/liminal/about");
    const page = await app.visitor.get("/auth/callback?token_hash=abc&type=email&next=https://evil.example");
    expect(page.data("routes/auth-callback").next).toBeNull();
  }));

  test("missing its token, or a code Supabase refuses, asks for a new one", () => inApp(async (app) => {
    app.auth.exchangeCodeForSession.mockResolvedValue({ data: { user: null }, error: new Error("bad code") });
    for (const query of ["", "?token_hash=abc&type=recovery", "?error=access_denied", "?code=spent"]) {
      expect((await app.visitor.get(`/auth/callback${query}`)).location, query).toBe("/sign-in?error=link");
    }
    expect((await app.visitor.post("/auth/callback", { token_hash: "" })).location).toBe("/sign-in?error=link");
    expect(app.auth.verifyOtp).not.toHaveBeenCalled();
  }));

  test("from Google signs in with its code and goes on to the page the cookie remembers", () => inApp(async (app) => {
    const ada = await app.member();
    app.auth.exchangeCodeForSession.mockResolvedValue({ data: { user: { id: ada.id } }, error: null });
    const page = await app.visitor.get("/auth/callback?code=good", { cookie: `join_return=${SESSION}` });
    expect([page.status, page.location]).toEqual([303, JOIN]);
    expect(app.auth.exchangeCodeForSession).toHaveBeenCalledWith("good");
  }));
});

test("signing out ends only this device's session, and only from a form post", () => inApp(async (app) => {
  const ada = await app.member();
  expect((await app.as(ada).get("/sign-out")).location).toBe("/");
  expect(app.auth.signOut).not.toHaveBeenCalled();
  expect((await app.as(ada).post("/sign-out")).location).toBe("/");
  expect(app.auth.signOut).toHaveBeenCalledWith({ scope: "local" });
}));

describe("one-click sign-in from Limicon to Liminal Calendar", () => {
  const LIMINAL = "https://liminal.example";

  /** Liminal Calendar at its own address, with Supabase giving sign-in tokens to its secret key. */
  function apart(app: TestApp) {
    app.env.LIMINAL_URL = `${LIMINAL}/liminal`;
    app.env.SUPABASE_SECRET_KEY = "sb_secret_x";
    const tokensFor: string[] = [];
    vi.stubGlobal("fetch", async (url: string | URL, init: RequestInit) => {
      expect(String(url)).toContain("http://supabase.test/auth/v1/admin/generate_link");
      tokensFor.push(JSON.parse(String(init.body)).email);
      return Response.json({ id: "u", hashed_token: "hashed", action_link: "http://supabase.test/x", verification_type: "magiclink" });
    });
    app.auth.verifyOtp.mockImplementation(async () => ({ data: { user: { id: "u" }, session: {} }, error: null }) as never);
    return tokensFor;
  }
  /** Step 1 on Liminal's address, then step 2 on Limicon's as `who`: the address step 2 goes to, and the browser's cookie. */
  async function start(app: TestApp, who: Person | null, next = "/liminal/members") {
    const first = await app.visitor.get(`${LIMINAL}/liminal/handoff/start?next=${encodeURIComponent(next)}`);
    expect(first.location).toMatch(/^\/liminal\/handoff\?state=/);
    const second = await app.as(who).get(first.location!);
    return { to: second.location!, cookie: cookiesFrom(first) };
  }

  test("signs in the same account at Liminal's address, and its code works once", () => inApp(async (app) => {
    const tokensFor = apart(app);
    const ada = await app.person();
    expect((await app.visitor.get(`${LIMINAL}/liminal/sign-in?next=/liminal/members`)).text).toContain("Continue with your Limicon account");
    const { to, cookie } = await start(app, ada);
    expect(to).toMatch(new RegExp(`^${LIMINAL}/auth/handoff\\?`));
    const done = await app.visitor.get(to, { cookie });
    expect(done.location).toBe("/liminal/members");
    expect(tokensFor).toEqual([ada.email]);
    expect(app.auth.verifyOtp).toHaveBeenCalledWith({ token_hash: "hashed", type: "email" });
    expect(done.headers.getSetCookie()).toEqual([expect.stringMatching(/^liminal_handoff=;.*Max-Age=0/)]);

    const replayed = await app.visitor.get(to, { cookie });
    expect(replayed.location).toBe("/liminal/sign-in?handoff=failed&next=%2Fliminal%2Fmembers");
    expect(tokensFor).toHaveLength(1);
  }));

  test("refuses a code opened in another browser, or after a minute, and that uses it up", () => inApp(async (app) => {
    const tokensFor = apart(app);
    const [ada, eve] = [await app.person(), await app.person()];
    const [hers, other] = [await start(app, ada), await start(app, eve)];
    for (const cookie of [other.cookie, hers.cookie]) {
      expect((await app.visitor.get(hers.to, { cookie })).location).toContain("handoff=failed");
    }
    await app.db`update public.liminal_handoffs set expires_at = now() - interval '1 second'`;
    expect((await app.visitor.get(other.to, { cookie: other.cookie })).location).toContain("handoff=failed");
    expect(tokensFor).toEqual([]);
  }));

  test("sends visitors and deactivated accounts back to sign in with their email", () => inApp(async (app) => {
    apart(app);
    const former = await app.person();
    await app.db`update public.profiles set deactivated_at = now() where id = ${former.id}`;
    for (const who of [null, former]) {
      expect((await start(app, who)).to).toBe(`${LIMINAL}/liminal/sign-in?next=%2Fliminal%2Fmembers&handoff=signed-out`);
    }
  }));

  test("gives codes only to Liminal's address, from Limicon's, and only for Liminal's pages", () => inApp(async (app) => {
    apart(app);
    const ada = await app.person();
    const state = "a".repeat(43);
    expect((await start(app, ada, "https://evil.example/")).to).toMatch(new RegExp(`^${LIMINAL}/auth/handoff\\?next=%2Fliminal&code=`));
    // On the wrong address, or before Liminal has its own, each step only opens the page.
    expect((await app.as(ada).get(`${LIMINAL}/liminal/handoff?state=${state}`)).location).toBe("/liminal");
    expect((await app.as(ada).get("/liminal/handoff/start")).location).toBe("/liminal");
    expect((await app.as(ada).get("/auth/handoff?next=https://evil.example")).location).toBe("/liminal");
    delete app.env.LIMINAL_URL;
    expect((await app.as(ada).get(`/liminal/handoff?state=${state}`)).location).toBe("/liminal");
    expect((await app.visitor.get("/liminal/sign-in")).text).not.toContain("Continue with your Limicon account");
  }));

  test("says it didn't work when Supabase refuses", () => inApp(async (app) => {
    apart(app);
    const { to, cookie } = await start(app, await app.person());
    vi.stubGlobal("fetch", async () => Response.json({ message: "no" }, { status: 500 }));
    const done = await app.visitor.get(to, { cookie });
    expect(done.location).toContain("handoff=failed");
    expect((await app.visitor.get(done.location!)).text).toContain("That didn't work. Try the button again");
  }));
});
