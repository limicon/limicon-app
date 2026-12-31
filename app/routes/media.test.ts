import { describe, expect, test } from "vitest";

import { connectTestApp } from "../test/app";
import { hideRemovedMedia } from "../lib/removed-media.server";
import { pngFile } from "../test/media";

const { inApp } = connectTestApp();

describe("an uploaded file", () => {
  const key = (ext: string) => `${crypto.randomUUID()}.${ext}`;

  test("opens for anyone with its address, as the kind its name says and never as a page", () => inApp(async (app) => {
    const [picture, notes, deck] = [key("png"), key("txt"), key("pptx")];
    // The uploader's own claim about the type counts for nothing.
    for (const name of [picture, notes, deck]) await app.media.put(name, "<script>alert(1)</script>", { httpMetadata: { contentType: "text/html" } });
    const type = async (name: string) => {
      const file = await app.visitor.get(`/media/${name}`);
      expect(file.headers.get("Content-Security-Policy")).toContain("sandbox");
      expect(file.headers.get("X-Content-Type-Options")).toBe("nosniff");
      return [file.headers.get("Content-Type"), file.headers.get("Content-Disposition")!.split(";")[0]];
    };
    expect(await type(picture)).toEqual(["image/png", "inline"]);
    expect(await type(notes)).toEqual(["text/plain; charset=utf-8", "attachment"]);
    expect((await type(deck))[1]).toBe("attachment");
  }));

  test("isn't there under any other address, private chat pictures included", () => inApp(async (app) => {
    const id = crypto.randomUUID();
    for (const stored of [`chat/${id}.png`, `${id}.svg`, `${id}.html`, "secret.png"]) {
      await app.media.put(stored, "x");
      expect((await app.visitor.get(`/media/${encodeURIComponent(stored)}`)).status, stored).toBe(404);
    }
    expect((await app.visitor.get(`/media/${id}.png`)).status).toBe(404);
  }));

  test("downloads under the name it was uploaded with, in any language", () => inApp(async (app) => {
    const saved = async (filename: string) => {
      const name = key("pdf");
      await app.media.put(name, "x", { customMetadata: { filename } });
      return (await app.visitor.get(`/media/${name}`)).headers.get("Content-Disposition");
    };
    expect(await saved("program.pdf")).toBe('inline; filename="program.pdf"');
    expect(await saved('a"; filename="b.exe\r\n.pdf')).toBe('inline; filename="a; filename=b.exe.pdf"');
    // Cut to length halfway through an emoji.
    expect(await saved("party\ud83c.pdf")).toBe('inline; filename="party.pdf"');
    expect(await saved("プログラム (été).pdf")).toBe(
      `inline; filename="_____ (_t_).pdf"; filename*=UTF-8''%E3%83%97%E3%83%AD%E3%82%B0%E3%83%A9%E3%83%A0%20%28%C3%A9t%C3%A9%29.pdf`,
    );
  }));
});

test("a photo taken off the site opens only for admins, and comes back if it's used again", () => inApp(async (app) => {
  const [ada, admin] = [await app.member(), await app.admin()];
  const [first, second, waiting, unsaved] = Array.from({ length: 4 }, () => `${crypto.randomUUID()}.png`) as [string, string, string, string];
  const old = new Date(Date.now() - 25 * 60 * 60 * 1000);
  for (const [key, uploaded] of [[first, new Date()], [second, old], [waiting, new Date()], [unsaved, old]] as const) {
    await app.media.put(key, "x", { uploaded, customMetadata: { filename: "me.png" } });
  }
  await app.media.put("voice/note.webm", "x", { uploaded: old });
  const wear = (key: string) => app.db`update public.profiles set avatar_key = ${key} where id = ${ada.id}`;
  const sweep = () => hideRemovedMedia(app.db, app.media as unknown as R2Bucket);
  const opens = async (who: typeof ada | null, key: string) => (await app.as(who).get(`/media/${key}`)).status;

  await wear(first);
  await sweep();
  expect([await opens(null, first), await opens(null, waiting), await opens(null, unsaved)]).toEqual([200, 200, 404]);

  await wear(second);
  await sweep();
  expect([await opens(null, second), await opens(null, first), await opens(ada, first)]).toEqual([200, 404, 404]);
  const seen = await app.as(admin).get(`/media/${first}`);
  expect([seen.status, seen.headers.get("Cache-Control"), seen.headers.get("Content-Disposition")]).toEqual([200, "private, no-store", 'inline; filename="me.png"']);

  // Rich text counts as using a picture too.
  await app.db`insert into public.community_posts (author_id, body, body_doc) values (${ada.id}, 'Look', ${app.db.json({ type: "image", attrs: { src: `/media/${first}` } })})`;
  await sweep();
  expect(await opens(null, first)).toBe(200);
  expect(app.media.files.has("voice/note.webm")).toBe(true);
}));

test("only members can add a photo, and only a real picture", () => inApp(async (app) => {
  const photo = () => ({ file: pngFile() });
  const account = await app.as(await app.person()).post("/upload/photo", photo());
  expect(account.status).toBe(403);
  const ada = await app.member();
  const fake = await app.as(ada).post("/upload/photo", { file: new File(["<svg onload=alert(1)>"], "photo.png", { type: "image/png" }) });
  expect(fake.status).toBe(400);
  expect(app.media.files.size).toBe(0);
  const { url } = (await app.as(ada).post("/upload/photo", photo())).actionData;
  expect((await app.visitor.get(url)).headers.get("Content-Type")).toBe("image/png");
}));

test("the live build's address is never cached", () => inApp(async (app) => {
  const page = await app.visitor.get("/version?build=old");
  expect(page.json()).toEqual({ build: expect.any(String) });
  expect(page.headers.get("Cache-Control")).toBe("no-store");
}));
