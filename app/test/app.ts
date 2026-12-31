/// <reference types="node" />
/**
 * Runs requests against the whole app in Node: the real route table, root middleware, route guards,
 * loaders, actions and server rendering, on a test's own rolled-back transaction. It covers what a
 * page does and says without a browser or a build, in milliseconds. What needs a browser (clicks,
 * hydration, live updates) or workerd stays in `e2e/`.
 *
 *   const { inApp } = connectTestApp();
 *   test("…", () => inApp(async (app) => {
 *     const ada = await app.member({ first: "Ada" });
 *     const page = await app.as(ada).get("/members/profile");
 *     expect(page.text).toContain("Ada");
 *   }));
 *
 * Only Supabase's sign-in, R2 and `cloudflare:workers` are stand-ins. Any request that logs an error
 * throws it, React's rendering warnings included, unless the test asks for `app.logged`.
 */
import {
  createRequestHandler,
  matchRoutes,
  UNSAFE_withComponentProps as withComponentProps,
  UNSAFE_withErrorBoundaryProps as withErrorBoundaryProps,
  type RouteObject,
  type ServerBuild,
} from "react-router";
import { vi } from "vitest";

import routeConfig from "../routes";
import type { Db } from "../lib/db.server";
import { connectTestDb } from "../lib/test-db";
import { env, settled } from "./cloudflare-workers";
import { factories, type Person } from "./factories";
import { fakeBucket } from "./media";
import { fakeSupabase, type FakeAuth } from "./supabase";

type Module = Record<string, any>;
type Entry = { id: string; parentId?: string; path?: string; index?: boolean; file: string };

const modules = {
  ...import.meta.glob<Module>("../routes/**/*.{ts,tsx}"),
  "../root.tsx": () => import("../root") as Promise<Module>,
};

const table: Record<string, Entry> = { root: { id: "root", path: "", file: "root.tsx" } };

/** The route table as React Router matches it, recording each route in `table` on the way. */
function toRoutes(config: Awaited<typeof routeConfig>, parentId: string): RouteObject[] {
  return config.map((route) => {
    const id = route.id ?? route.file.replace(/\.tsx?$/, "");
    table[id] = { id, parentId, path: route.path, index: route.index, file: route.file };
    return { id, path: route.path, index: route.index, children: route.children && toRoutes(route.children, id) } as RouteObject;
  });
}
const routes: RouteObject[] = [{ id: "root", path: "", children: toRoutes(await routeConfig, "root") }];

/** Every route's address pattern and id, for tests that sweep the app. */
export const allRoutes = Object.values(table)
  .filter((entry) => entry.id !== "root")
  .map((entry) => {
    const parts: string[] = [];
    for (let at: Entry | undefined = entry; at; at = at.parentId ? table[at.parentId] : undefined) if (at.path) parts.unshift(at.path);
    return { id: entry.id, pattern: `/${parts.join("/")}`, load: modules[`../${entry.file}` as keyof typeof modules]! };
  });

// What the current request uses. A test file's requests run one at a time.
let database: Db;
let auth: FakeAuth;
let captured: { loaderData: Record<string, unknown>; actionData: unknown; errors: unknown[] };

// The routes load through `import()` below, after these, so they get the stand-ins.
// The real module is loaded first: loaded inside the stand-in, while routes load alongside, it can
// arrive before it has any exports.
const realDb = await vi.importActual<object>("../lib/db.server");
vi.doMock("../lib/db.server", () => ({ ...realDb, createDb: () => database }));
vi.doMock("../lib/supabase.server", () => ({ createSupabaseClient: () => auth.client }));

const unwrap = (value: any) => (value && typeof value === "object" && value.type === "DataWithResponseInit" ? value.data : value);

/**
 * A route's module as React Router's build plugin leaves it, its component given the loader's data as
 * props, with what the loader and action return kept for the test to read.
 */
function recording(id: string, module: Module): Module {
  const wrapped: Module = { ...module };
  if (module.default) wrapped.default = withComponentProps(module.default);
  if (module.ErrorBoundary) wrapped.ErrorBoundary = withErrorBoundaryProps(module.ErrorBoundary);
  if (module.loader) wrapped.loader = async (args: unknown) => {
    const result = await module.loader(args);
    captured.loaderData[id] = unwrap(result);
    return result;
  };
  if (module.action) wrapped.action = async (args: unknown) => {
    const result = await module.action(args);
    captured.actionData = unwrap(result);
    return result;
  };
  return wrapped;
}

/** The routes an address matches, the outermost first. */
const idsFor = (pathname: string) => (matchRoutes(routes, pathname) ?? []).map((match) => match.route.id!);

const handlers = new Map<string, Promise<ReturnType<typeof createRequestHandler>>>();

/** A request handler holding only the routes that match `pathname`, so a test file loads just the pages it opens. */
function handlerFor(pathname: string) {
  const ids = idsFor(pathname);
  const key = ids.join() || "none";
  let handler = handlers.get(key);
  if (!handler) handlers.set(key, (handler = build(ids.length ? ids : ["root"], ids.length === 0)));
  return handler;
}

async function build(ids: string[], unmatched: boolean) {
  const entry = await import("../entry.server");
  const loaded = await Promise.all(ids.map(async (id) => [id, recording(id, await modules[`../${table[id]!.file}` as keyof typeof modules]!())] as const));
  const build = {
    entry: {
      module: {
        ...entry,
        handleError: (error: unknown, args: any) => {
          captured.errors.push(error);
          entry.handleError(error, args);
        },
      },
    },
    routes: Object.fromEntries(loaded.map(([id, module]) => [id, { ...table[id]!, module }])),
    assets: {
      entry: { imports: [], module: "/entry.js" },
      routes: Object.fromEntries(loaded.map(([id, m]) => [id, {
        id, parentId: table[id]!.parentId, path: table[id]!.path, index: table[id]!.index, module: `/${id}.js`,
        hasAction: Boolean(m.action), hasLoader: Boolean(m.loader), hasClientAction: false, hasClientLoader: false,
        hasClientMiddleware: false, hasDefaultExport: Boolean(m.default), hasErrorBoundary: Boolean(m.ErrorBoundary),
      }])),
      url: "/manifest.js",
      version: "test",
    },
    publicPath: "/", assetsBuildDirectory: "", future: {}, ssr: true, isSpaMode: false, prerender: [],
    routeDiscovery: { mode: "initial", manifestPath: "/__manifest" },
  };
  if (unmatched) build.routes.root = { ...build.routes.root!, path: "never" };
  return createRequestHandler(build as unknown as ServerBuild, "production");
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', nbsp: " ", "#x27": "'", "#39": "'" };

/** The words a page shows, without its markup, scripts or styles. */
export function textOf(html: string): string {
  return html
    .replace(/<(script|style|head)\b[^>]*>[\s\S]*?<\/\1>/g, " ")
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<[^>]+>/g, " ")
    .replace(/&(amp|lt|gt|quot|nbsp|#x27|#39);/g, (_, name: string) => ENTITIES[name]!)
    .replace(/\s+/g, " ")
    .trim();
}

export class Page {
  constructor(readonly response: Response, readonly html: string, private readonly seen: typeof captured, readonly bytes: Uint8Array, private readonly routeIds: string[]) {}
  get status() { return this.response.status; }
  get headers() { return this.response.headers; }
  /** Where the response redirects to, without the app's own origin, or null. */
  get location() { return this.headers.get("Location")?.replace(ORIGIN, "") ?? null; }
  get text() { return textOf(this.html); }
  /** What the action returned. */
  get actionData(): any { return this.seen.actionData; }
  /** What a route's loader returned: the page's own unless `id` names another, such as a layout. */
  data(id?: string): any {
    return this.seen.loaderData[id ?? this.routeIds.at(-1)!];
  }
  json(): any { return JSON.parse(this.html); }
}

export const ORIGIN = "http://localhost:5173";

type Fields = Record<string, string | number | boolean | Blob | null | undefined | readonly (string | Blob)[]>;

/** A form post's body: arrays repeat the field, `true` is a ticked box, and null or false leaves it out. */
export function formOf(fields: Fields): FormData {
  const form = new FormData();
  for (const [name, value] of Object.entries(fields)) {
    for (const each of Array.isArray(value) ? value : [value]) {
      if (each === null || each === undefined || each === false) continue;
      form.append(name, each instanceof Blob ? each : each === true ? "on" : String(each));
    }
  }
  return form;
}

type Options = { headers?: Record<string, string>; cookie?: string };

export type TestApp = ReturnType<typeof createApp>;

function createApp(tx: Db) {
  const media = fakeBucket();
  const logged: unknown[][] = [];
  let expectLogs = false;

  async function send(viewer: Person | null, path: string, init: RequestInit, options: Options = {}): Promise<Page> {
    auth.viewer = viewer;
    captured = { loaderData: {}, actionData: undefined, errors: [] };
    const seen = captured;
    const headers = new Headers({ ...options.headers, ...(options.cookie ? { Cookie: options.cookie } : {}) });
    const request = new Request(new URL(path, ORIGIN), { ...init, headers });
    const quiet = [vi.spyOn(console, "error"), vi.spyOn(console, "warn")].map((spy) => spy.mockImplementation((...args) => void logged.push(args)));
    const before = logged.length;
    try {
      const response = await (await handlerFor(new URL(request.url).pathname))(request);
      const bytes = new Uint8Array(await response.arrayBuffer());
      await settled();
      // The change log's actor lasts for the transaction, which here outlives the request.
      if (init.method) await tx`select set_config('app.actor', '', true)`;
      const problem = seen.errors.find((error) => error instanceof Error);
      if (problem && !expectLogs) throw problem;
      // Errors thrown as responses, such as a 404, are only warned about.
      const complaint = logged.slice(before).find(([first]) => !(first && typeof first === "object" && "status" in first));
      if (complaint && !expectLogs) throw new Error(`${path} logged: ${complaint.map((part) => (typeof part === "string" ? part : JSON.stringify(part))).join(" ")}`);
      return new Page(response, new TextDecoder().decode(bytes), seen, bytes, idsFor(new URL(request.url).pathname));
    } finally {
      for (const spy of quiet) spy.mockRestore();
    }
  }

  const as = (viewer: Person | null) => ({
    get: (path: string, options?: Options) => send(viewer, path, {}, options),
    post: (path: string, fields: Fields | BodyInit = {}, options?: Options) =>
      send(viewer, path, {
        method: "POST",
        body: typeof fields === "string" || fields instanceof FormData || fields instanceof Uint8Array ? (fields as BodyInit) : formOf(fields as Fields),
      }, options),
    send: (path: string, init: RequestInit, options?: Options) => send(viewer, path, init, options),
  });

  return {
    db: tx,
    /** The settings and bindings the middleware reads, such as `STRIPE_SECRET_KEY`. */
    env,
    media,
    get auth() { return auth; },
    /** Everything logged so far. Reading it says the test expects errors, so they no longer throw. */
    get logged() { expectLogs = true; return logged; },
    as,
    /** Someone who hasn't signed in. */
    visitor: as(null),
    ...factories(tx),
  };
}

export function connectTestApp() {
  const { inRolledBackTransaction, sql } = connectTestDb();

  /** Runs `work` with the app on its own transaction, which rolls back afterwards. */
  async function inApp(work: (app: TestApp) => Promise<void>) {
    await inRolledBackTransaction(async (tx) => {
      // The app opens transactions of its own, which are savepoints here, and closes its connection.
      const savepoint = (...args: unknown[]) => (tx as any).savepoint(args.at(-1));
      const db = new Proxy(tx, {
        get: (target, key) => (key === "begin" ? savepoint : key === "end" ? async () => {} : Reflect.get(target, key)),
      });
      database = db;
      auth = fakeSupabase();
      for (const key of Object.keys(env)) delete env[key];
      const app = createApp(db);
      Object.assign(env, {
        APP_URL: ORIGIN,
        HYPERDRIVE: { connectionString: "" },
        SUPABASE_URL: "http://supabase.test",
        SUPABASE_PUBLISHABLE_KEY: "test",
        GOOGLE_SIGN_IN_ENABLED: "false",
        SEARCH_INDEXING: "off",
        MEDIA: app.media,
      });
      await work(app);
    });
  }

  return { inApp, sql };
}
