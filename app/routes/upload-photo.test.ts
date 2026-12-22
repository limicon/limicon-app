import { expect, test } from "vitest";

import { connectTestApp } from "../test/app";
import { pngFile } from "../test/media";

const { inApp } = connectTestApp();

test("members and admins upload a picture, stored under a name of our own with who sent it", () => inApp(async (app) => {
  for (const who of [await app.member(), await app.admin()]) {
    const { key, url } = (await app.as(who).post("/upload/photo", { file: pngFile("../../me and my cat.png") })).actionData;
    expect(key).toMatch(/^[0-9a-f-]{36}\.png$/);
    expect(url).toContain(key);
    expect(app.media.files.get(key)).toMatchObject({ httpMetadata: { contentType: "image/png" }, customMetadata: { uploadedBy: who.id } });
  }
}));

test("someone without a ticket, or whose ticket was refunded or account closed, stores nothing", () => inApp(async (app) => {
  const [visitor, refunded, closed] = [await app.person(), await app.person(), await app.member()];
  await app.ticket(refunded, "refunded");
  await app.db`update public.profiles set deactivated_at = now() where id = ${closed.id}`;
  for (const who of [visitor, refunded, closed]) expect((await app.as(who).post("/upload/photo", { file: pngFile() })).status).not.toBe(200);
  const page = await app.as(visitor).post("/upload/photo", { file: pngFile() });
  expect([page.status, page.actionData]).toEqual([403, { error: "Only Limicon members can add photos." }]);
  expect(app.media.files.size).toBe(0);
}));
