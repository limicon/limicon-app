import { describe, expect, test } from "vitest";

import { PRIVILEGES, type Privilege } from "../lib/admin-roles";
import { allRoutes, connectTestApp } from "../test/app";

/**
 * Who may open each address, as a visitor would find it: every route is here, so a new one can't
 * ship without someone deciding who it's for. A privilege means anyone whose role has it, and
 * `organizing` an admin on the Organizing Team.
 */
type Access = "anyone" | "account" | "member" | "admin" | Privilege[];
const access: Record<string, Access> = {
  "routes/media": "anyone", "routes/version": "anyone", "routes/app": "anyone", "routes/api/events": "anyone", "routes/api/share": "anyone", "routes/auth-callback": "anyone", "routes/auth-handoff": "anyone", "routes/sign-out": "anyone",
  // Each checks a signature or password of its own.
  "routes/stripe-webhook": "anyone", "routes/postmark-inbound": "anyone", "routes/postmark-events": "anyone",
  "routes/upload-photo": "account", "routes/phone-alerts": "account",
  // Checks for itself, so signing in can come back to it.
  "routes/members/schedule-join": "anyone",
  // Any admin opens these; what they show goes by privilege.
  ...every("admin", "admin", ["layout", "overview", "tasks", "tasks-new", "tasks-task", "settings", "registration-preview", "users-csv", "upload"]),
  "routes/admin/users-csv": ["admin", "orders"],
  "routes/admin/users-resubscribe": ["admin", "email"],
  ...every("admin", ["admin", "email"], ["automation-edit", "automation-tracking", "automations", "campaign-templates", "campaign", "campaigns", "mailing-list", "mailing-list-csv"]),
  ...every("admin", ["admin", "inbox"], ["inbox-layout", "inbox", "inbox-compose", "inbox-settings", "inbox-groups", "inbox-group", "inbox-recipients", "inbox-thread"]),
  "routes/admin/emails": ["admin", "inbox", "email"],
  ...every("admin", ["admin"], ["archive", "co-creation", "form-submissions-kind", "incidents", "reports", "role", "session-edit", "sessions", "team", "user"]),
  "routes/admin/users": ["admin", "orders"],
  ...every("admin", ["insights"], ["insights-layout", "insights", "insights-summary", "insights-features", "insights-registration", "insights-sessions", "insights-community", "insights-forms", "insights-csv", "insights-badge"]),
  // Old addresses, which only lead to the pages that replaced them.
  ...every("admin", "admin", ["form-submissions", "guests", "orders", "roles"]),
  ...every("admin", ["organizing"], ["discussions", "discussions-pictures", "discussions-reactions", "discussions-version", "schedule", "schedule-busy", "schedule-google", "schedule-mine"]),
  ...every("admin", ["settings"], ["custom-form-edit", "custom-form-preview", "custom-form-responses", "form-edit", "form-preview", "forms", "stitchfest-applications", "limicon-layout", "limicon-new", "limicon-event", "limicon-tickets", "limicon-discounts", "limicon-settings", "limicon-links", "limicon-stitchfest", "registration-form"]),
  // Viewing Limicon Events; Guests, Sessions and Revenue keep to what the console's own pages for them take.
  ...every("admin", ["settings", "orders"], ["limicon", "limicon-view", "limicon-view-index", "limicon-overview"]),
  "routes/admin/limicon-guests": ["admin", "orders"],
  "routes/admin/limicon-sessions": ["admin"],
  "routes/admin/limicon-revenue": ["orders"],
  ...every("admin", ["website"], ["faq", "policies", "policy-edit", "website", "website-page"]),
};

function every(area: string, who: Access, names: string[]) {
  return Object.fromEntries(names.map((name) => [`routes/${area}/${name}`, who]));
}

const accessOf = (id: string): Access | undefined =>
  access[id] ?? (id.startsWith("routes/members/") ? "member" : /^routes\/(public|liminal)\//.test(id) ? "anyone" : undefined);

const { inApp } = connectTestApp();

const ID = "11111111-1111-4111-8111-111111111111";
/** A real-looking address for a route: its guard runs before anything looks the id up. */
const addressOf = (pattern: string) => pattern.replace(/:(\w+)\??/g, (_, name: string) => (/Id$/.test(name) ? ID : "example"));

/** A layout with no page at its own address, which another route answers: one of its tabs shows its guard. */
const tabOf: Record<string, string> = { "routes/admin/limicon-layout": "/event" };

const guarded = allRoutes.map((route) => ({ ...route, who: accessOf(route.id)!, path: addressOf(route.pattern) + (tabOf[route.id] ?? "") }));
const inAdmin = guarded.filter((r) => r.id.startsWith("routes/admin/"));

test("every route says who it's for", () => {
  expect(allRoutes.filter((r) => !accessOf(r.id)).map((r) => r.id)).toEqual([]);
  const ids = new Set(allRoutes.map((r) => r.id));
  expect(Object.keys(access).filter((id) => !ids.has(id))).toEqual([]);
});

/** Both ways in: opening the address, and posting to it, which runs the action. */
async function bothWays(as: { get: (p: string) => Promise<any>; post: (p: string) => Promise<any> }, route: (typeof guarded)[number]) {
  const module = await route.load();
  return [
    ...(module.loader || module.default ? [["GET", await as.get(route.path)]] : []),
    ...(module.action ? [["POST", await as.post(route.path)]] : []),
  ] as [string, { status: number; location: string | null }][];
}

describe("the Members area", () => {
  test("sends away visitors, accounts without a ticket, refunded ones and deactivated members, whatever they ask for", () => inApp(async (app) => {
    const account = await app.person();
    const refunded = await app.person();
    await app.ticket(refunded, "refunded");
    const deactivated = await app.member();
    await app.db`update public.profiles set deactivated_at = now() where id = ${deactivated.id}`;
    const routes = guarded.filter((r) => r.who === "member" && !r.id.endsWith("/layout"));
    expect(routes.length).toBeGreaterThan(40);
    for (const who of [null, account, refunded, deactivated]) {
      const let_in: string[] = [];
      for (const route of routes) {
        for (const [method, page] of await bothWays(app.as(who), route)) {
          if (page.status !== 302 || page.location !== "/members-only") let_in.push(`${method} ${route.path}: ${page.status} ${page.location}`);
        }
      }
      expect(let_in).toEqual([]);
    }
  }), 60_000);

  test("waits for a comp ticket's registration, even for an admin", () => inApp(async (app) => {
    const guest = await app.person();
    await app.ticket(guest, "comp", { registered: false });
    const admin = await app.admin();
    await app.ticket(admin, "comp", { registered: false });
    for (const who of [guest, admin]) {
      expect((await app.as(who).get("/members")).location).toBe("/tickets");
      expect((await app.as(who).post("/members/experience", { experience: "simple" })).location).toBe("/tickets");
    }
  }));
});

describe("the admin console", () => {
  test("sends visitors to sign in and doesn't admit it exists to anyone else, a deactivated admin included", () => inApp(async (app) => {
    const member = await app.member();
    const formerAdmin = await app.admin({ teams: ["organizing"] });
    await app.db`update public.profiles set deactivated_at = now() where id = ${formerAdmin.id}`;
    const wrong: string[] = [];
    for (const route of inAdmin.filter((r) => !r.id.endsWith("/layout"))) {
      for (const [method, page] of await bothWays(app.visitor, route)) if (page.location !== "/sign-in") wrong.push(`visitor ${method} ${route.path}: ${page.status}`);
      for (const who of [member, formerAdmin]) {
        for (const [method, page] of await bothWays(app.as(who), route)) if (page.status !== 404) wrong.push(`${who.name} ${method} ${route.path}: ${page.status}`);
      }
    }
    expect(wrong).toEqual([]);
  }), 60_000);

  test("refuses a role with every privilege but the ones a page needs, and opens to each one that's enough", () => inApp(async (app) => {
    const wrong: string[] = [];
    const roles = new Map<string, Awaited<ReturnType<typeof app.helper>>>();
    const helperWith = async (privileges: Privilege[]) => {
      const key = [...privileges].sort().join();
      if (!roles.has(key)) roles.set(key, await app.helper(privileges));
      return roles.get(key)!;
    };
    const admin = await app.admin();
    const organizer = await app.admin({ teams: ["organizing"] });
    for (const route of inAdmin) {
      if (!Array.isArray(route.who)) continue;
      const needs = route.who;
      const others = await helperWith(PRIVILEGES.map((p) => p.key).filter((p) => !needs.includes(p)));
      const outsiders = needs.includes("organizing") ? [others, admin] : [others];
      for (const who of outsiders) {
        for (const [method, page] of await bothWays(app.as(who), route)) if (page.status !== 403) wrong.push(`without ${needs}: ${method} ${route.path} gave ${page.status}`);
      }
      const enough = needs.map((p) => (p === "organizing" ? organizer : p === "admin" ? admin : helperWith([p])));
      for (const who of await Promise.all(enough)) {
        const module = await route.load();
        if (!module.loader) continue;
        const page = await app.as(who).get(route.path);
        if (page.status === 403) wrong.push(`${who.name} with enough of ${needs}: GET ${route.path} gave 403`);
      }
    }
    expect(wrong).toEqual([]);
  }), 60_000);
});

test("uploading a photo needs an account", () => inApp(async (app) => {
  expect((await app.visitor.post("/upload/photo")).location).toBe("/sign-in");
}));
