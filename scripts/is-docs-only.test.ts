import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { afterAll, beforeAll, expect, test } from "vitest";

// A repository of its own, so nothing here depends on this one's history or state.
const repo = mkdtempSync(join(tmpdir(), "docs-only-"));
const script = resolve("scripts/is-docs-only.mjs");
const git = (...args: string[]) =>
  execFileSync("git", ["-c", "user.name=T", "-c", "user.email=t@example.org", "-c", "core.autocrlf=false", "-c", "commit.gpgsign=false", ...args], { cwd: repo, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();

function write(files: Record<string, string>) {
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(repo, path)), { recursive: true });
    writeFileSync(join(repo, path), text);
  }
  git("add", "-A");
}

function run(args: string[], env: Record<string, string> = {}) {
  const { stdout, status } = spawnSync(process.execPath, [script, ...args], { cwd: repo, encoding: "utf8", env: { ...process.env, GITHUB_OUTPUT: "", ...env } });
  return { answer: stdout.trim(), status };
}

let base = "";
beforeAll(() => {
  git("init", "-q");
  write({ "docs/guide.md": "guide\n", "app/page.ts": "page with enough words in it to count as a rename\n", "README.md": "read me\n" });
  git("commit", "-qm", "start");
  base = git("rev-parse", "HEAD");
});
afterAll(() => rmSync(repo, { recursive: true, force: true }));

/** What the script says of these staged changes, which are then dropped. */
function staged(change: () => void) {
  change();
  try {
    return run(["--staged"]).answer;
  } finally {
    git("reset", "-q", "--hard");
  }
}

test("calls a change docs-only when it touches nothing but docs/ and the root guides", () => {
  expect(staged(() => write({ "docs/guide.md": "changed\n", "docs/deep/new.md": "new\n", "AGENTS.md": "a\n", "README.md": "changed\n" }))).toBe("true");
});

test("runs the checks for anything else, however it's mixed in or named", () => {
  expect(staged(() => write({ "docs/guide.md": "changed\n", "app/page.ts": "changed\n" }))).toBe("false");
  expect(staged(() => write({ "app/README.md": "new\n" }))).toBe("false");
  expect(staged(() => write({ "docs-site/app.ts": "new\n" }))).toBe("false");
  expect(staged(() => git("mv", "app/page.ts", "docs/page.ts"))).toBe("false");
  expect(staged(() => git("rm", "-q", "app/page.ts"))).toBe("false");
});

test("compares a branch with where it left the base, and tells GitHub", () => {
  git("checkout", "-qb", "words");
  write({ "docs/guide.md": "changed\n" });
  git("commit", "-qm", "docs");
  git("checkout", "-qb", "moved-on", base);
  write({ "app/page.ts": "changed on the base meanwhile\n" });
  git("commit", "-qm", "app");
  git("checkout", "-q", "words");
  const output = join(repo, ".git", "github-output");
  writeFileSync(output, "");
  expect(run(["moved-on"], { GITHUB_OUTPUT: output }).answer).toBe("true");
  expect(readFileSync(output, "utf8")).toBe("docs_only=true\n");
  git("checkout", "-q", "moved-on");
  expect(run([base]).answer).toBe("false");
});

test("runs the checks when it can't tell, and refuses arguments it doesn't know", () => {
  expect(run(["--staged"]).answer).toBe("false");
  for (const unknown of ["", "0".repeat(40), "f".repeat(40), "no-such-branch"]) expect(run([unknown])).toEqual({ answer: "false", status: 0 });
  for (const args of [[], ["--stagd"], [base, base]]) expect(run(args).status).toBe(2);
});
