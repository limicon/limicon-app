import { afterEach, describe, expect, test, vi } from "vitest";

import type { Db } from "./db.server";
import { readTracking } from "./email-tracking";
import { recordTracking } from "./email-tracking.server";
import { queueTensionAlert, queueUpdatePostEmails, sendDueEmails } from "./email-outbox.server";
import { connectTestDb } from "./test-db";

// Runs against the local Supabase database from `npm run db:start`.
const { inRolledBackTransaction } = connectTestDb();

const ORIGIN = "https://limicon.test";

async function newAccount(tx: Db, firstName: string | null = "Pat") {
  const email = `outbox-test-${crypto.randomUUID()}@example.org`;
  const [user] = await tx<{ id: string }[]>`
    insert into auth.users (id, email, aud, role, raw_user_meta_data)
    values (gen_random_uuid(), ${email}, 'authenticated', 'authenticated', ${tx.json(firstName ? { given_name: firstName } : {})})
    returning id
  `;
  return { id: user!.id, email };
}

async function newEdition(tx: Db, year: number) {
  const [edition] = await tx<{ id: string }[]>`insert into public.editions (year) values (${year}) returning id`;
  return Number(edition!.id);
}

/** Stands in for Postmark, keeping what each call sent. `refuse` addresses get a 422, `down` ones a 500. */
function fakePostmark({ refuse = [], down = [] }: { refuse?: string[]; down?: string[] } = {}) {
  const sent: { To: string; Subject: string; TextBody: string; MessageStream: string }[] = [];
  vi.stubGlobal("fetch", vi.fn(async (_url: string, init: { body: string }) => {
    const email = JSON.parse(init.body);
    if (refuse.includes(email.To)) return new Response(JSON.stringify({ ErrorCode: 406, Message: "Inactive recipient" }), { status: 422 });
    if (down.includes(email.To)) return new Response(JSON.stringify({ ErrorCode: 100, Message: "Maintenance" }), { status: 500 });
    sent.push(email);
    return new Response(JSON.stringify({ MessageID: crypto.randomUUID() }));
  }));
  return sent;
}

/** Makes every queued email due now, as if its wait had passed. */
const makeDue = (tx: Db) => tx`update public.email_outbox set send_after = now() - interval '1 second', claimed_until = null`;

const queued = (tx: Db, profileId: string) =>
  tx<{ automation: string; attempts: number; lastError: string | null }[]>`
    select automation, attempts, last_error as "lastError" from public.email_outbox where profile_id = ${profileId}`;

afterEach(() => vi.unstubAllGlobals());

describe("automated emails", () => {
  test("a paid or comp ticket queues its confirmation once; imported and refunded ones don't", async () => {
    await inRolledBackTransaction(async (tx) => {
      const edition = await newEdition(tx, 2093);
      const [paid, comp, imported, refunded] = await Promise.all(["Ada", "Bo", "Cy", "Di"].map((n) => newAccount(tx, n)));
      await tx`insert into public.tickets (profile_id, edition_id, status) values (${paid.id}, ${edition}, 'paid'), (${comp.id}, ${edition}, 'comp')`;
      await tx`insert into public.tickets (profile_id, edition_id, status, imported) values (${imported.id}, ${edition}, 'paid', true)`;
      await tx`insert into public.tickets (profile_id, edition_id, status) values (${refunded.id}, ${edition}, 'refunded')`;
      // A comp turned paid is already confirmed.
      await tx`update public.tickets set status = 'paid' where profile_id = ${comp.id}`;

      expect(await queued(tx, paid.id)).toMatchObject([{ automation: "ticket_confirmation" }]);
      expect(await queued(tx, comp.id)).toMatchObject([{ automation: "comp_ticket" }]);
      expect(await queued(tx, imported.id)).toEqual([]);
      expect(await queued(tx, refunded.id)).toEqual([]);

      const sent = fakePostmark();
      expect(await sendDueEmails(tx, { token: "token", origin: ORIGIN })).toEqual({ sent: 2, dropped: 0, failed: 0 });
      const ada = sent.find((e) => e.To === paid.email)!;
      expect(ada.Subject).toBe("You're in: your Limicon 2093 ticket");
      expect(ada.TextBody).toContain("Hi Ada,");
      expect(ada.TextBody).toContain(`${ORIGIN}/members`);
      expect(ada.MessageStream).toBe("account-and-sessions");
      expect(await queued(tx, paid.id)).toEqual([]);
      const [record] = await tx`select automation from public.email_sends where email = ${paid.email}`;
      expect(record).toMatchObject({ automation: "ticket_confirmation" });
    });
  });

  test("a notification waits, then emails only a member who chose it and hasn't read it", async () => {
    await inRolledBackTransaction(async (tx) => {
      const [author, wants, read, declined, off] = await Promise.all(["Ada", "Bo", "Cy", "Di", "Ed"].map((n) => newAccount(tx, n)));
      await tx`update public.profiles set email_notify = '{mention}' where id in (${wants.id}, ${read.id}, ${off.id})`;
      await tx`update public.profiles set email_notify = '{update_post}' where id = ${declined.id}`;
      await tx`update public.profiles set email_notifications = false where id = ${off.id}`;
      const [post] = await tx<{ id: string }[]>`insert into public.community_posts (author_id, body) values (${author.id}, 'Hello, Bo and friends') returning id`;
      for (const who of [wants, read, declined, off]) {
        await tx`insert into public.notifications (recipient_id, actor_id, kind, post_id) values (${who.id}, ${author.id}, 'mention', ${post!.id})`;
      }
      await tx`update public.notifications set read_at = now() where recipient_id = ${read.id}`;

      const sent = fakePostmark();
      // Not due for ten minutes.
      expect(await sendDueEmails(tx, { token: "token", origin: ORIGIN })).toEqual({ sent: 0, dropped: 0, failed: 0 });
      await makeDue(tx);
      expect(await sendDueEmails(tx, { token: "token", origin: ORIGIN })).toEqual({ sent: 1, dropped: 3, failed: 0 });
      expect(sent).toHaveLength(1);
      expect(sent[0]).toMatchObject({ To: wants.email, Subject: "Ada mentioned you on Community", MessageStream: "notifications" });
      expect(sent[0]!.TextBody).toContain("Hello, Bo and friends");
      expect(sent[0]!.TextBody).toContain(`${ORIGIN}/members/community?post=${post!.id}`);
    });
  });

  test("a new Updates post emails this Limicon's members who chose it, not its author", async () => {
    await inRolledBackTransaction(async (tx) => {
      const edition = await newEdition(tx, 2094);
      const [author, holder, optedOut, noTicket] = await Promise.all(["Ada", "Bo", "Cy", "Di"].map((n) => newAccount(tx, n)));
      for (const who of [author, holder, optedOut]) {
        await tx`insert into public.tickets (profile_id, edition_id, status, imported) values (${who.id}, ${edition}, 'paid', true)`;
      }
      await tx`update public.profiles set email_notify = '{}' where id = ${optedOut.id}`;
      const [post] = await tx<{ id: string }[]>`
        insert into public.update_posts (author_id, title, body) values (${author.id}, 'Opening night', '{"type": "doc", "content": []}') returning id`;

      await queueUpdatePostEmails(tx, { postId: post!.id, editionId: edition, authorId: author.id, everyone: false });
      await queueUpdatePostEmails(tx, { postId: post!.id, editionId: edition, authorId: author.id, everyone: false });
      const rows = await tx<{ profileId: string }[]>`select profile_id as "profileId" from public.email_outbox where update_post_id = ${post!.id}`;
      expect(rows.map((r) => r.profileId)).toEqual([holder.id]);
      expect(rows.map((r) => r.profileId)).not.toContain(noTicket.id);

      const sent = fakePostmark();
      await sendDueEmails(tx, { token: "token", origin: ORIGIN });
      expect(sent).toMatchObject([{ To: holder.email, Subject: "Limicon update: Opening night", MessageStream: "updates" }]);
    });
  });

  test("an Updates post for everyone reaches members who turned Updates emails off, without an unsubscribe stream", async () => {
    await inRolledBackTransaction(async (tx) => {
      const edition = await newEdition(tx, 2097);
      const [author, optedOut] = await Promise.all(["Ada", "Cy"].map((n) => newAccount(tx, n)));
      await tx`insert into public.tickets (profile_id, edition_id, status, imported) values (${optedOut.id}, ${edition}, 'paid', true)`;
      await tx`update public.profiles set email_notifications = false where id = ${optedOut.id}`;
      const [post] = await tx<{ id: string }[]>`
        insert into public.update_posts (author_id, title, body) values (${author.id}, 'Room change', '{"type": "doc", "content": []}') returning id`;

      await queueUpdatePostEmails(tx, { postId: post!.id, editionId: edition, authorId: author.id, everyone: true });
      const sent = fakePostmark();
      await sendDueEmails(tx, { token: "token", origin: ORIGIN });
      expect(sent).toMatchObject([{ To: optedOut.email, MessageStream: "account-and-sessions" }]);
    });
  });

  test("a host asking for support emails the team once", async () => {
    await inRolledBackTransaction(async (tx) => {
      const edition = await newEdition(tx, 2095);
      const host = await newAccount(tx, "Grace");
      const [session] = await tx<{ id: string }[]>`
        insert into public.sessions (edition_id, title, time_zone, session_types, starts_at, ends_at, published)
        values (${edition}, 'Listening Circle', 'UTC', '{dialog}', '2000-03-10T15:00Z', '2000-03-10T16:00Z', true) returning id`;
      await queueTensionAlert(tx, { sessionId: session!.id, hostId: host.id });
      await queueTensionAlert(tx, { sessionId: session!.id, hostId: host.id });

      const sent = fakePostmark();
      expect(await sendDueEmails(tx, { token: "token", origin: ORIGIN })).toEqual({ sent: 1, dropped: 0, failed: 0 });
      expect(sent[0]).toMatchObject({ To: "team@limicon.org", Subject: "A host asked for support: Listening Circle" });
      expect(sent[0]!.TextBody).toContain("Grace reported tensions");
    });
  });

  test("an email Postmark can't send now waits and tries again; one it refuses for its address isn't retried", async () => {
    await inRolledBackTransaction(async (tx) => {
      const edition = await newEdition(tx, 2096);
      const [later, refused] = await Promise.all(["Ada", "Bo"].map((n) => newAccount(tx, n)));
      await tx`insert into public.tickets (profile_id, edition_id, status) values (${later.id}, ${edition}, 'paid'), (${refused.id}, ${edition}, 'paid')`;

      fakePostmark({ refuse: [refused.email], down: [later.email] });
      expect(await sendDueEmails(tx, { token: "token", origin: ORIGIN })).toEqual({ sent: 0, dropped: 0, failed: 2 });
      expect(await queued(tx, later.id)).toMatchObject([{ attempts: 1, lastError: expect.stringContaining("Maintenance") }]);
      expect(await queued(tx, refused.id)).toEqual([]);
      const [record] = await tx`select error from public.email_sends where email = ${refused.email}`;
      expect(record!.error).toContain("Inactive recipient");
      // Not due again for a minute.
      expect(await sendDueEmails(tx, { token: "token", origin: ORIGIN })).toEqual({ sent: 0, dropped: 0, failed: 0 });
    });
  });

  test("unsubscribing from Updates emails through Postmark turns the choice off in Settings, and only that", async () => {
    await inRolledBackTransaction(async (tx) => {
      const member = await newAccount(tx, "Ada");
      await tx`update public.profiles set email_notify = '{update_post,mention}' where id = ${member.id}`;
      await recordTracking(tx, readTracking({ RecordType: "SubscriptionChange", Recipient: member.email.toUpperCase(), MessageStream: "updates", SuppressSending: true, SuppressionReason: "ManualSuppression" })!);
      const [after] = await tx<{ on: boolean; notify: string[] }[]>`
        select email_notifications as on, email_notify as notify from public.profiles where id = ${member.id}`;
      expect(after).toEqual({ on: true, notify: ["mention"] });
    });
  });
});
