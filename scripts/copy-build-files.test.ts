import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { afterEach, beforeEach, expect, test } from "vitest";

const script = resolve("scripts/copy-build-files.mjs");
let folder = "";
const sent = () => (existsSync(join(folder, "sent")) ? readFileSync(join(folder, "sent"), "utf8").trim().split("\n").sort() : []);

function build(mode: string, names: string[]) {
  const write = (path: string, text: string) => {
    const file = join(folder, ".cloudflare/output/v1", path);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, text);
  };
  write("config.json", JSON.stringify({ settings: { accountId: "acct" }, buildContext: { mode } }));
  write("workers/default/worker.config.json", JSON.stringify({ env: { MEDIA: { type: "r2", name: "uploads" } } }));
  for (const name of names) write(`workers/default/assets/assets/${name}`, `contents of ${name}`);
}

/** Runs the script with a stand-in for Cloudflare that gives each file these statuses in turn, then 200. */
function run(args: string[], { token = "test-token", statuses = [] as number[] } = {}) {
  const standIn = `
    import { appendFileSync } from "node:fs";
    const statuses = ${JSON.stringify(statuses)}, tries = {};
    globalThis.fetch = async (url, { method, headers, body }) => {
      const status = statuses[tries[url] = (tries[url] ?? -1) + 1] ?? 200;
      if (status === 200) appendFileSync("sent", [method, url, headers["Content-Type"], headers.Authorization, body].join(" ") + "\\n");
      return new Response("{}", { status });
    };`;
  writeFileSync(join(folder, "stand-in.mjs"), standIn);
  const { status, stdout, stderr } = spawnSync(process.execPath, ["--import", "./stand-in.mjs", script, ...args], {
    cwd: folder, encoding: "utf8", env: { ...process.env, CLOUDFLARE_API_TOKEN: token },
  });
  return { status, stdout, stderr };
}

beforeEach(() => { folder = mkdtempSync(join(tmpdir(), "copy-build-")); });
afterEach(() => rmSync(folder, { recursive: true, force: true }));

test("copies each file to the build's own account and bucket, trying again after a failure", () => {
  build("hosted", ["app-1.js", "app-2.css"]);
  expect(run([], { statuses: [500] })).toMatchObject({ status: 0, stdout: "Copied 2 files to uploads.\n" });
  const address = "https://api.cloudflare.com/client/v4/accounts/acct/r2/buckets/uploads/objects/build/assets";
  expect(sent()).toEqual([
    `PUT ${address}/app-1.js text/javascript; charset=utf-8 Bearer test-token contents of app-1.js`,
    `PUT ${address}/app-2.css text/css; charset=utf-8 Bearer test-token contents of app-2.css`,
  ]);
});

test("fails when a file can't be copied, without printing the token", () => {
  build("hosted", ["app-1.js"]);
  const { status, stderr } = run([], { statuses: [403, 403, 403] });
  expect(status).toBe(1);
  expect(stderr).toContain("app-1.js: status 403");
  expect(stderr).not.toContain("test-token");
});

test("sends nothing on a dry run, without a token, from a local build, or with a kind of file the app can't serve", () => {
  build("hosted", ["app-1.js"]);
  expect(run(["--dry-run"], { token: "" })).toMatchObject({ status: 0, stdout: expect.stringContaining("build/assets/app-1.js") });
  expect(run([], { token: "" }).status).toBe(1);
  expect(run(["--dryrun"]).status).toBe(1);
  build("production", []);
  expect(run([]).stderr).toContain("isn't for the hosted app");
  build("hosted", ["tune-1.mid"]);
  expect(run([]).stderr).toContain("no type for tune-1.mid");
  expect(sent()).toEqual([]);
});
