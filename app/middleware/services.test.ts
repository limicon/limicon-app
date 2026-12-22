import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import { connectTestApp, type TestApp } from "../test/app";

const { inApp } = connectTestApp();

/** What Supabase's client writes while it answers a request, and the work left for after the response. */
const supabase = { writes: (_: Headers) => {} };
const after = { calendar: vi.fn(async () => {}), adminCalendar: vi.fn(async () => {}), phones: vi.fn(async () => {}) };
let auth: TestApp["auth"];

// The routes load after these, as in `connectTestApp`, whose own stand-in for Supabase drops the cookies.
vi.doMock("../lib/supabase.server", () => ({
  createSupabaseClient: (_: Request, headers: Headers) => {
    supabase.writes(headers);
    return auth.client;
  },
}));
vi.doMock("../lib/google-calendar.server", async (original) => ({ ...(await original<object>()), runCalendarSync: after.calendar }));
vi.doMock("../lib/admin-event-sync.server", async (original) => ({ ...(await original<object>()), runAdminEventSync: after.adminCalendar }));
vi.doMock("../lib/phone-alerts.server", async (original) => ({ ...(await original<object>()), sendDuePhoneAlerts: after.phones }));

const withApp = (work: (app: TestApp) => Promise<void>) => inApp(async (app) => {
  auth = app.auth;
  await work(app);
});

beforeEach(() => {
  supabase.writes = () => {};
  for (const mock of Object.values(after)) mock.mockReset().mockResolvedValue(undefined);
});
afterEach(() => vi.unstubAllEnvs());

const GOOGLE = ["GOOGLE_CALENDAR_CLIENT_ID", "GOOGLE_CALENDAR_CLIENT_SECRET", "GOOGLE_CALENDAR_REFRESH_TOKEN", "GOOGLE_CALENDAR_ID", "GOOGLE_INVITES_CALENDAR_ID"];

describe("every response", () => {
  test("carries the security headers, and scripts run only with its own nonce", () => withApp(async (app) => {
    // The CSP is left off under `npm run dev`, which Vitest counts as.
    vi.stubEnv("DEV", false);
    const nonces = new Set<string>();
    for (const path of ["/faq", "/faq", "/no/such/page"]) {
      const page = await app.visitor.get(path);
      const nonce = /script-src 'self' 'nonce-([^']+)'/.exec(page.headers.get("Content-Security-Policy")!)?.[1];
      expect(page.headers.get("X-Frame-Options"), path).toBe("DENY");
      expect(page.html, path).toContain(`nonce="${nonce}"`);
      const inline = [...page.html.matchAll(/<script\b([^>]*)>/g)].filter(([, attributes]) => !attributes!.includes("src="));
      expect(inline.length, path).toBeGreaterThan(0);
      for (const [, attributes] of inline) expect(attributes, path).toContain(`nonce="${nonce}"`);
      nonces.add(nonce!);
    }
    expect(nonces.size).toBe(3);
    for (const path of ["/sign-out", "/version", "/stripe/webhook"]) {
      expect((await app.visitor.get(path)).headers.get("X-Content-Type-Options"), path).toBe("nosniff");
    }
  }));

  test("keeps the site out of search results unless indexing is switched on", () => withApp(async (app) => {
    expect((await app.visitor.get("/faq")).headers.get("X-Robots-Tag")).toBe("noindex, nofollow");
    app.env.SEARCH_INDEXING = "on";
    expect((await app.visitor.get("/faq")).headers.get("X-Robots-Tag")).toBeNull();
  }));

  test("passes on every cookie Supabase wrote, beside the page's own, and stays out of shared caches", () => withApp(async (app) => {
    supabase.writes = (headers) => {
      headers.append("Set-Cookie", "sb-token.0=a; Path=/");
      headers.append("Set-Cookie", "sb-token.1=b; Path=/");
      headers.set("Cache-Control", "private, no-store");
    };
    const page = await app.visitor.get("/sign-in");
    expect(page.headers.getSetCookie()).toEqual([
      expect.stringMatching(/^liminal_return=;/), expect.stringContaining("Max-Age=0"), "sb-token.0=a; Path=/", "sb-token.1=b; Path=/",
    ]);
    expect(page.headers.get("Cache-Control")).toBe("private, no-store");
    const redirected = await app.as(await app.member()).get("/sign-in");
    expect(redirected.location).toBe("/members");
    expect(redirected.headers.getSetCookie()).toHaveLength(2);
  }));

  test("to an address with no page says so, and a HEAD request gets the same answer without the page", () => withApp(async (app) => {
    const missing = await app.visitor.get("/no/such/page");
    expect(missing.status).toBe(404);
    expect(missing.text).toContain("Page not found");
    const head = await app.visitor.send("/no/such/page", { method: "HEAD" });
    expect([head.status, head.html]).toEqual([404, ""]);
    const found = await app.visitor.send("/faq", { method: "HEAD" });
    expect([found.status, found.html, found.headers.get("X-Frame-Options")]).toEqual([200, "", "DENY"]);
  }));

  test("to a page that breaks says nothing of why, and logs it", () => withApp(async (app) => {
    app.auth.signInWithOtp.mockRejectedValueOnce(new Error("secret detail"));
    const { logged } = app;
    const page = await app.visitor.post("/sign-in", { email: "ada@example.org" });
    expect(page.status).toBe(500);
    expect(page.text).toContain("Something went wrong");
    expect(page.html).not.toContain("secret detail");
    expect(logged).toContainEqual([expect.objectContaining({ method: "POST", path: "/sign-in", error: expect.objectContaining({ message: "secret detail" }) })]);
  }));
});

describe("a signed-in form post", () => {
  const words = (text: string) => JSON.stringify({ type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text }] }] });

  test("records who made each change in the change log", () => withApp(async (app) => {
    const ada = await app.member();
    await app.as(ada).post("/members/experience", { experience: "simple" });
    const [entry] = await app.db`
      select actor_id as actor from public.change_log where table_name = 'profiles' and row_id = ${ada.id} order by id desc limit 1
    `;
    expect(entry).toEqual({ actor: ada.id });
  }));

  test("syncs calendars after the response, once each, but opening a page doesn't", () => withApp(async (app) => {
    const ada = await app.member();
    for (const name of GOOGLE) app.env[name] = "set";
    await app.as(ada).get("/members/profile");
    expect(after.calendar).not.toHaveBeenCalled();
    await app.as(ada).post("/members/experience", { experience: "simple" });
    expect([after.calendar.mock.calls.length, after.adminCalendar.mock.calls.length, after.phones.mock.calls.length]).toEqual([1, 1, 0]);
  }));

  test("still succeeds when a calendar sync fails, and the other one runs", () => withApp(async (app) => {
    const ada = await app.member();
    for (const name of GOOGLE) app.env[name] = "set";
    after.calendar.mockRejectedValue(new Error("Google is down"));
    after.adminCalendar.mockRejectedValue(new Error("Google is still down"));
    const { logged } = app;
    expect((await app.as(ada).post("/members/experience", { experience: "simple" })).status).toBeLessThan(400);
    expect(logged.map(([first]) => (first as { message: string }).message)).toEqual(["Calendar sync failed", "Admin calendar sync failed"]);
  }));

  test("sends the phone alerts it queued once a push key is set, and a failure there doesn't undo the post", () => withApp(async (app) => {
    const ada = await app.admin({ teams: ["organizing"] });
    const discuss = (text: string) => app.as(ada).post("/admin/discussions", { intent: "post", doc: words(text) });
    await discuss("Without a key");
    expect(after.phones).not.toHaveBeenCalled();
    app.env.PUSH_KEY = "push";
    await app.as(ada).post("/admin/discussions", { intent: "post", doc: "" });
    expect(after.phones).not.toHaveBeenCalled();
    after.phones.mockRejectedValue(new Error("Push service down"));
    const { logged } = app;
    expect((await discuss("With a key")).actionData).toEqual({ ok: true });
    expect(after.phones).toHaveBeenCalledTimes(1);
    expect(logged).toEqual([[expect.objectContaining({ message: "Phone alerts failed" })]]);
  }));
});
