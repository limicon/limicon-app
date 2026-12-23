// Copies the hosted build's files under /assets into the uploads bucket, before a deploy. While the
// deploy spreads, a server without one of them serves the copy (app/lib/build-files.ts).
//
//   node scripts/copy-build-files.mjs             copies them, with CLOUDFLARE_API_TOKEN
//   node scripts/copy-build-files.mjs --dry-run   lists them, without contacting Cloudflare
//
// The account and bucket come from the build itself, so the copies go where that build looks for
// them. Every file is sent each time, so a copy's upload date says when a deploy last used it.
// Exits 1 if any file couldn't be copied, or if a file is of a kind the app wouldn't serve.

import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";

import { buildFileCopy } from "../app/lib/build-files.ts";

const OUTPUT = ".cloudflare/output/v1";
const WORKER = join(OUTPUT, "workers/default");
const AT_ONCE = 10;
const TRIES = 3;

function fail(message) {
  console.error(`copy-build-files: ${message}`);
  process.exit(1);
}

const args = process.argv.slice(2);
const dryRun = args[0] === "--dry-run";
if (args.length > (dryRun ? 1 : 0)) fail("usage: node scripts/copy-build-files.mjs [--dry-run]");

const readJson = (path) => JSON.parse(readFileSync(path, "utf8"));
const { settings, buildContext } = readJson(join(OUTPUT, "config.json"));
if (buildContext?.mode !== "hosted") fail("the last build isn't for the hosted app. Run `npm run build:hosted` first.");
const bucket = readJson(join(WORKER, "worker.config.json")).env?.MEDIA?.name;
if (!settings?.accountId || !bucket) fail("the build doesn't name its account and MEDIA bucket.");

const names = readdirSync(join(WORKER, "assets/assets"));
const files = names.map((name) => ({ name, copy: buildFileCopy(`/assets/${name}`) }));
const unknown = files.filter((file) => !file.copy).map((file) => file.name);
if (unknown.length) fail(`app/lib/build-files.ts has no type for ${unknown.join(", ")}`);

if (dryRun) {
  for (const { copy } of files) console.log(`${copy.key}  ${copy.type}`);
  console.log(`Would copy ${files.length} files to ${bucket}.`);
  process.exit(0);
}

const token = process.env.CLOUDFLARE_API_TOKEN;
if (!token) fail("CLOUDFLARE_API_TOKEN isn't set.");
const api = `https://api.cloudflare.com/client/v4/accounts/${settings.accountId}/r2/buckets/${bucket}/objects/`;

async function copyFile({ name, copy }) {
  const body = readFileSync(join(WORKER, "assets/assets", name));
  for (let tries = 1; ; tries++) {
    let problem;
    try {
      const response = await fetch(api + copy.key, {
        method: "PUT",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": copy.type },
        body,
        signal: AbortSignal.timeout(30_000),
      });
      await response.arrayBuffer();
      if (response.ok) return true;
      problem = `status ${response.status}`;
    } catch (error) {
      problem = error.message;
    }
    if (tries === TRIES) {
      console.error(`copy-build-files: ${name}: ${problem}`);
      return false;
    }
    await sleep(1000 * tries);
  }
}

const waiting = [...files];
let failed = 0;
await Promise.all(
  Array.from({ length: AT_ONCE }, async () => {
    for (let file = waiting.shift(); file; file = waiting.shift()) if (!(await copyFile(file))) failed++;
  }),
);
if (failed) fail(`${failed} of ${files.length} files couldn't be copied.`);
console.log(`Copied ${files.length} files to ${bucket}.`);
