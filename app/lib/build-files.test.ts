import { describe, expect, test, vi } from "vitest";

import { buildFileCopy, serveBuildFile } from "./build-files";

const bucket = (files: Record<string, string>) => ({
  get: vi.fn(async (key: string) => (key in files ? { body: new Response(files[key]).body!, httpEtag: '"abc"' } : null)),
});
const ask = (path: string, method = "GET") => new Request(`https://app.test${path}`, { method });

describe("a build file this version doesn't have", () => {
  const files = { "build/assets/home-B1_x-9.js": "run()", "private.png": "secret", "build/secret.png": "secret" };

  test("is served from its copy, as the kind its name says", async () => {
    const response = await serveBuildFile(ask("/assets/home-B1_x-9.js?v=1"), bucket(files));
    expect(response?.status).toBe(200);
    expect(response?.headers.get("Content-Type")).toBe("text/javascript; charset=utf-8");
    expect(response?.headers.get("Cache-Control")).toContain("immutable");
    expect(await response?.text()).toBe("run()");
  });

  test("answers HEAD without the file, and leaves other methods alone", async () => {
    const head = await serveBuildFile(ask("/assets/home-B1_x-9.js", "HEAD"), bucket(files));
    expect(head?.status).toBe(200);
    expect(await head?.text()).toBe("");
    expect(await serveBuildFile(ask("/assets/home-B1_x-9.js", "POST"), bucket(files))).toBeNull();
  });

  test("is left to the app when there's no copy", async () => {
    expect(await serveBuildFile(ask("/assets/gone-1234.js"), bucket(files))).toBeNull();
  });
});

test("no address outside the build's files reaches the bucket, where private uploads are kept", async () => {
  const uploads = bucket({});
  for (const path of ["/", "/members", "/media/private.png", "/assets/", "/assets/chat/a.png", "/assets/../private.png", "/assets/%2e%2e/private.png", "/assets/..%2fprivate.png", "/assets/page.html", "/assets/app.js.map", "/assets/x.constructor"]) {
    expect(await serveBuildFile(ask(path), uploads), path).toBeNull();
  }
  expect(uploads.get).not.toHaveBeenCalled();
  expect(buildFileCopy("/assets/lora-latin-DvN3.woff2")).toEqual({ key: "build/assets/lora-latin-DvN3.woff2", type: "font/woff2" });
});
