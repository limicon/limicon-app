import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

/** What the scheduled run did, in order, and which steps fail. */
const run = vi.hoisted(() => ({ did: [] as string[], failing: new Set<string>(), served: [] as string[] }));
const step = vi.hoisted(() => (name: string) => async () => {
  run.did.push(name);
  if (run.failing.has(name)) throw new Error(`${name} broke`);
});

vi.mock("virtual:react-router/server-build", () => ({}));
vi.mock("react-router", async (original) => ({
  ...(await original<object>()),
  createRequestHandler: () => async (request: Request) => {
    run.served.push(request.url);
    return new Response("the app");
  },
}));
vi.mock("../lib/db.server", async (original) => ({ ...(await original<object>()), createDb: () => ({ end: step("disconnect") }) }));
vi.mock("../lib/analytics-totals.server", () => ({ rollUpAnalytics: step("count statistics") }));
vi.mock("../lib/phone-alerts-send.server", () => ({ sendDuePhoneAlerts: step("phone alerts") }));
vi.mock("../lib/sessions.server", () => ({ extendOpenSeries: step("extend series") }));
vi.mock("../lib/inbox.server", () => ({ purgeDeletedThreads: step("purge threads") }));
vi.mock("../lib/google-calendar.server", () => ({ googleCalendarConfig: () => null, runCalendarSync: step("calendar sync") }));
vi.mock("../lib/admin-event-sync.server", () => ({ runAdminEventSync: step("admin calendar sync") }));
vi.mock("../lib/admin-alerts.server", () => ({ queueTimedAlerts: step("queue scheduled updates") }));
vi.mock("../lib/email-outbox.server", () => ({
  purgeFinishedEmails: step("purge emails"),
  queueHostEmails: step("queue host emails"),
  queueEventReminders: step("queue event reminders"),
  sendDueEmails: step("send emails"),
}));

const { default: worker } = await import("../../workers/app");

const ENV = { APP_URL: "https://limicon.example", HYPERDRIVE: { connectionString: "" }, PUSH_KEY: "push", POSTMARK_SERVER_TOKEN: "token" };
const EVERY_STEP = [
  "phone alerts", "extend series", "purge threads", "calendar sync", "admin calendar sync",
  "purge emails", "queue host emails", "queue event reminders", "queue scheduled updates", "send emails", "disconnect",
];

let logged: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  run.did.length = 0;
  run.served.length = 0;
  run.failing.clear();
  logged = vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => void vi.restoreAllMocks());

describe("the scheduled run", () => {
  const scheduled = (env: object = ENV) => (worker.scheduled as (...args: unknown[]) => Promise<void>)({ cron: "* * * * *" }, env, {});

  test("sends phone alerts before anything slow, and emails once they're all queued", async () => {
    await scheduled();
    expect(run.did).toEqual(EVERY_STEP);
    expect(logged).not.toHaveBeenCalled();
  });

  test("goes on after any step fails, and logs which", async () => {
    for (const failing of EVERY_STEP.slice(0, -1)) {
      run.did.length = 0;
      logged.mockClear();
      run.failing = new Set([failing]);
      await scheduled();
      expect(run.did, failing).toEqual(EVERY_STEP);
      expect(logged.mock.calls, failing).toEqual([[{ message: expect.stringMatching(/^Scheduled run: .+ failed$/), error: expect.objectContaining({ message: `${failing} broke` }) }]]);
    }
  });

  test("the daily trigger only counts statistics", async () => {
    await (worker.scheduled as (...args: unknown[]) => Promise<void>)({ cron: "20 9 * * *" }, ENV, {});
    expect(run.did).toEqual(["count statistics", "disconnect"]);
  });

  test("sends no alerts or emails without their keys", async () => {
    await scheduled({ ...ENV, PUSH_KEY: " ", POSTMARK_SERVER_TOKEN: undefined });
    expect(run.did).toEqual(EVERY_STEP.filter((name) => name !== "phone alerts" && name !== "send emails"));
  });
});

describe("a request", () => {
  const open = (url: string, env: object = ENV) =>
    (worker.fetch as unknown as (request: Request, env: object) => Promise<Response>)(new Request(url), env);

  test("to Liminal Calendar's own domain opens its pages there, and Limicon's at Limicon's address", async () => {
    const home = await open("https://liminalcalendar.com/?q=tea");
    expect([home.status, home.headers.get("Location")]).toEqual([302, "https://liminalcalendar.com/liminal?q=tea"]);
    const tickets = await open("https://www.liminalcalendar.com/tickets?step=contact");
    expect([tickets.status, tickets.headers.get("Location")]).toEqual([302, "https://limicon.example/tickets?step=contact"]);
    expect(run.served).toEqual([]);
    expect(await (await open("https://liminalcalendar.com/liminal/about")).text()).toBe("the app");
  });

  test("whose path looks like another site's address stays on Limicon's", async () => {
    expect((await open("https://liminalcalendar.com//evil.example/x")).headers.get("Location")).toBe("https://limicon.example//evil.example/x");
  });

  test("to Limicon's address is served as it is", async () => {
    expect(await (await open("https://limicon.example/")).text()).toBe("the app");
    expect(run.served).toEqual(["https://limicon.example/"]);
  });
});
