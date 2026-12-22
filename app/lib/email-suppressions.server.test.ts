import { afterEach, describe, expect, test, vi } from "vitest";

import type { Db } from "./db.server";
import { resubscribe } from "./email-suppressions.server";
import { connectTestDb } from "./test-db";

const { inRolledBackTransaction } = connectTestDb();

afterEach(() => vi.unstubAllGlobals());

/** Someone with every choice off, whose address Postmark stopped sending `stops` to. */
async function stoppedPerson(tx: Db, stops: Record<string, string>) {
  const email = `stop-${crypto.randomUUID()}@example.org`;
  const [user] = await tx<{ id: string }[]>`insert into auth.users (id, email, aud, role) values (gen_random_uuid(), ${email}, 'authenticated', 'authenticated') returning id`;
  await tx`update public.profiles set email_notifications = false, email_notify = '{}' where id = ${user!.id}`;
  for (const [stream, reason] of Object.entries(stops)) await tx`insert into public.email_unsubscribes (email, stream, reason) values (${email}, ${stream}, ${reason})`;
  return {
    email,
    choices: async () => (await tx`select email_notifications as "all", email_notify as each from public.profiles where id = ${user!.id}`)[0],
    left: async () => (await tx`select stream from public.email_unsubscribes where email = ${email} order by stream`).map((r) => r.stream),
  };
}

/** Postmark, which lifts stops on every stream but `refusing`. Returns the streams asked for. */
function stubPostmark(refusing: string[] = []) {
  const asked: string[] = [];
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    const stream = /message-streams\/([^/]+)\//.exec(String(url))![1]!;
    asked.push(stream);
    const { EmailAddress } = JSON.parse(String(init.body)).Suppressions[0];
    return Response.json({ Suppressions: [{ EmailAddress, Status: refusing.includes(stream) ? "Failed" : "Deleted", Message: "" }] });
  });
  return asked;
}

describe("starting someone's emails again", () => {
  test("lifts what can be lifted, never a spam complaint, and turns on only the choices that go with it", () => inRolledBackTransaction(async (tx) => {
    const person = await stoppedPerson(tx, { notifications: "spam", updates: "unsubscribe", newsletters: "bounce" });
    const asked = stubPostmark();
    const { lifted, left } = await resubscribe(tx, "token", ` ${person.email.toUpperCase()} `);
    expect(lifted.map((s) => s.stream)).toEqual(["newsletters", "updates"]);
    expect(left).toEqual([{ stream: "notifications", reason: "spam" }]);
    expect(asked).toEqual(["newsletters", "updates"]);
    expect(await person.left()).toEqual(["notifications"]);
    expect(await person.choices()).toEqual({ all: false, each: ["update_post"] });
  }));

  test("keeps a stop Postmark wouldn't lift, and leaves its choice off", () => inRolledBackTransaction(async (tx) => {
    const person = await stoppedPerson(tx, { notifications: "unsubscribe", updates: "unsubscribe" });
    stubPostmark(["updates"]);
    expect((await resubscribe(tx, "token", person.email)).left.map((s) => s.stream)).toEqual(["updates"]);
    expect(await person.left()).toEqual(["updates"]);
    expect(await person.choices()).toEqual({ all: true, each: [] });
  }));
});
