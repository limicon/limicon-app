import { afterEach, describe, expect, test, vi } from "vitest";

import { completeOrder } from "./checkout.server";
import type { Db } from "./db.server";
import { readTracking } from "./email-tracking";
import { recordTracking } from "./email-tracking.server";
import { queueEventReminders, queueHostEmails, queueRegistrationNudge, queueTensionAlert, queueUpdatePostEmails, sendDueEmails } from "./email-outbox.server";
import { listUsers } from "./admin-users.server";
import { readUserFilters } from "./admin-users";
import { resubscribe } from "./email-suppressions.server";
import type { IncidentAnswers } from "./incidents";
import { submitIncident } from "./incidents.server";
import { connectTestDb, takeOutbox } from "./test-db";

// Runs against the local Supabase database from `npm run db:start`.
const { inRolledBackTransaction: inTransaction } = connectTestDb();
vi.setConfig({ testTimeout: 30_000 });
/** Every test here sends what's queued, so each starts with an empty queue. */
const inRolledBackTransaction = (work: (tx: Db) => Promise<void>) =>
  inTransaction(async (tx) => {
    await takeOutbox(tx);
    await work(tx);
  });

const ORIGIN = "https://limicon.test";

type Account = { id: string; email: string };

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
  const sent: { To: string; Subject: string; TextBody: string; MessageStream: string; Attachments?: { Name: string; Content: string }[] }[] = [];
  vi.stubGlobal("fetch", vi.fn(async (url: string, init: { body: string }) => {
    if (url.includes("/suppressions/delete")) {
      const stream = url.split("/message-streams/")[1]!.split("/")[0];
      return new Response(JSON.stringify({ Suppressions: [{ Status: stream === "updates" ? "Deleted" : "Failed" }] }));
    }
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
    select automation, attempts, last_error as "lastError" from public.email_outbox where profile_id = ${profileId} and done_at is null`;

/** Leaves only what a test makes: earlier sessions in the local database stay out. */
async function clean(tx: Db) {
  await tx`update public.sessions set published = false where id in (select id from public.sessions where published for update skip locked)`;
}

afterEach(() => vi.unstubAllGlobals());

/** Drops queued emails to anyone else: every role holder in the database gets Announcements posts, other tests' included. */
async function keepOnly(tx: Db, people: { id: string }[]) {
  await tx`delete from public.email_outbox where profile_id <> all(${people.map((p) => p.id)}::uuid[])`;
}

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
      expect(sent[0]).toMatchObject({ To: wants.email, Subject: "Ada mentioned you on Community Discussions", MessageStream: "notifications" });
      expect(sent[0]!.TextBody).toContain("Hello, Bo and friends");
      expect(sent[0]!.TextBody).toContain(`${ORIGIN}/members/community?post=${post!.id}`);
    });
  });

  test("a new Announcements post emails this Limicon's members who chose it, not its author", async () => {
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
      await keepOnly(tx, [author, holder, optedOut, noTicket]);
      const rows = await tx<{ profileId: string }[]>`select profile_id as "profileId" from public.email_outbox where update_post_id = ${post!.id}`;
      expect(rows.map((r) => r.profileId)).toEqual([holder.id]);
      expect(rows.map((r) => r.profileId)).not.toContain(noTicket.id);

      const sent = fakePostmark();
      await sendDueEmails(tx, { token: "token", origin: ORIGIN });
      expect(sent).toMatchObject([{ To: holder.email, Subject: "Limicon update: Opening night", MessageStream: "updates" }]);
    });
  });

  test("an Announcements post for everyone reaches members who turned Announcements emails off, without an unsubscribe stream", async () => {
    await inRolledBackTransaction(async (tx) => {
      const edition = await newEdition(tx, 2097);
      const [author, optedOut] = await Promise.all(["Ada", "Cy"].map((n) => newAccount(tx, n)));
      await tx`insert into public.tickets (profile_id, edition_id, status, imported) values (${optedOut.id}, ${edition}, 'paid', true)`;
      await tx`update public.profiles set email_notifications = false where id = ${optedOut.id}`;
      const [post] = await tx<{ id: string }[]>`
        insert into public.update_posts (author_id, title, body) values (${author.id}, 'Room change', '{"type": "doc", "content": []}') returning id`;

      await queueUpdatePostEmails(tx, { postId: post!.id, editionId: edition, authorId: author.id, everyone: true });
      await keepOnly(tx, [author, optedOut]);
      const sent = fakePostmark();
      await sendDueEmails(tx, { token: "token", origin: ORIGIN });
      expect(sent).toMatchObject([{ To: optedOut.email, MessageStream: "account-and-sessions" }]);
    });
  });

  test("a host asking for support emails the team once, with their feedback below and attached", async () => {
    await inRolledBackTransaction(async (tx) => {
      const edition = await newEdition(tx, 2095);
      const host = await newAccount(tx, "Grace");
      const [session] = await tx<{ id: string }[]>`
        insert into public.sessions (edition_id, title, time_zone, session_types, starts_at, ends_at, published)
        values (${edition}, 'Listening Circle', 'UTC', '{dialog}', '2000-03-10T15:00Z', '2000-03-10T16:00Z', true) returning id`;
      await tx`
        insert into public.host_feedback (session_id, profile_id, experience, had_tensions, tensions_other, tensions_description, wants_support)
        values (${session!.id}, ${host.id}, '{energizing}', true, 'Talking over people', 'One person kept interrupting', true)`;
      await queueTensionAlert(tx, { sessionId: session!.id, hostId: host.id });
      await queueTensionAlert(tx, { sessionId: session!.id, hostId: host.id });

      const sent = fakePostmark();
      expect(await sendDueEmails(tx, { token: "token", origin: ORIGIN })).toEqual({ sent: 1, dropped: 0, failed: 0 });
      expect(sent[0]).toMatchObject({ To: "team@limicon.org", Subject: "A host asked for support: Listening Circle" });
      expect(sent[0]!.TextBody).toContain("Grace reported tensions");
      expect(sent[0]!.TextBody).toContain("One person kept interrupting");
      expect(sent[0]!.Attachments).toMatchObject([{ Name: "Session Host Feedback Listening Circle.html" }]);
      expect(atob(sent[0]!.Attachments![0]!.Content)).toContain("Other: Talking over people");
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

  test("unsubscribing from Announcements emails through Postmark turns the choice off in Settings, and only that", async () => {
    await inRolledBackTransaction(async (tx) => {
      const member = await newAccount(tx, "Ada");
      await tx`update public.profiles set email_notify = '{update_post,mention}' where id = ${member.id}`;
      await recordTracking(tx, readTracking({ RecordType: "SubscriptionChange", Recipient: member.email.toUpperCase(), MessageStream: "updates", SuppressSending: true, SuppressionReason: "ManualSuppression" })!);
      const [after] = await tx<{ on: boolean; notify: string[] }[]>`
        select email_notifications as on, email_notify as notify from public.profiles where id = ${member.id}`;
      expect(after).toEqual({ on: true, notify: ["mention"] });
    });
  });

  test("an incident report emails the team its answers, unless it's hidden from some admins", async () => {
    await inRolledBackTransaction(async (tx) => {
      const [reporter, admin] = await Promise.all(["Lin", "Sam"].map((n) => newAccount(tx, n)));
      const shown = await submitIncident(tx, reporter.id, INCIDENT);
      const hidden = await submitIncident(tx, reporter.id, { ...INCIDENT, description: "About an admin", hiddenFrom: [admin.id] });
      const sent = fakePostmark();
      expect(await sendDueEmails(tx, { token: "token", origin: ORIGIN })).toEqual({ sent: 2, dropped: 0, failed: 0 });
      const [full, notice] = sent.sort((a, b) => b.TextBody.length - a.TextBody.length);
      expect(full).toMatchObject({ To: "team@limicon.org", Subject: "New incident report" });
      expect(full!.TextBody).toContain("Lin sent an incident report.");
      expect(full!.TextBody).toContain("It happened on the board");
      expect(full!.Attachments).toHaveLength(1);
      expect(notice!.TextBody).toContain("A member sent an incident report.");
      expect(notice!.TextBody).not.toContain("About an admin");
      expect(notice!.TextBody).not.toContain("Lin");
      expect(notice!.Attachments).toBeUndefined();
      expect([shown, hidden]).toHaveLength(2);
    });
  });

  test("a report the reporter hid from an admin isn't mentioned to team@, unless no other admin would hear of it", async () => {
    await inRolledBackTransaction(async (tx) => {
      const [reporter, tagged, other, member] = await Promise.all(["Lin", "Sam", "Ada", "Bo"].map((n) => newAccount(tx, n)));
      for (const { id } of [tagged, other]) await tx`insert into public.admin_permissions (profile_id, permission) values (${id}, 'full')`;
      const file = (hiddenFrom: string[], hide = true) => submitIncident(tx, reporter.id, { ...INCIDENT, private: hide, hiddenFrom });
      const send = () => sendDueEmails(tx, { token: "token", origin: ORIGIN });
      const sent = fakePostmark();

      await file([tagged.id]);
      expect(await send()).toMatchObject({ sent: 0, failed: 0 });

      // Tagged in a Tag admins question without the box ticked, or only members tagged: a bare notice.
      await file([tagged.id], false);
      await file([member.id]);
      expect(await send()).toMatchObject({ sent: 2, failed: 0 });

      const admins = await tx<{ id: string }[]>`select distinct profile_id::text as id from public.admin_permissions where permission = 'full'`;
      await file(admins.map((a) => a.id));
      expect(await send()).toMatchObject({ sent: 1, failed: 0 });
      for (const notice of sent) {
        expect(notice.TextBody).toContain("A member sent an incident report.");
        expect(notice.TextBody).not.toContain("Lin");
      }
    });
  });

  test("hosts get a reminder a day before a Limicon session and a thank-you with their feedback form after", async () => {
    await inRolledBackTransaction(async (tx) => {
      await clean(tx);
      const edition = await newEdition(tx, 2098);
      const [host, done] = await Promise.all(["Ada", "Bo"].map((n) => newAccount(tx, n)));
      await tx`update public.profiles set time_zone = 'America/Chicago' where id = ${host.id}`;
      const session = async (title: string, startsIn: string, endsIn: string, editionId: number | null) => {
        const [row] = await tx<{ id: string }[]>`
          insert into public.sessions (edition_id, title, time_zone, session_types, starts_at, ends_at, published, year_round)
          values (${editionId}, ${title}, 'UTC', ${editionId ? "{dialog}" : "{in_person}"}, now() + ${startsIn}::interval, now() + ${endsIn}::interval, true, ${editionId === null})
          returning id`;
        return row!.id;
      };
      const soon = await session("Soon", "20 hours", "21 hours", edition);
      const later = await session("Later", "3 days", "3 days 1 hour", edition);
      const ended = await session("Ended", "-2 hours", "-1 hour", edition);
      const liminal = await session("Liminal only", "20 hours", "21 hours", null);
      for (const id of [soon, later, ended, liminal]) await tx`insert into public.session_hosts (session_id, profile_id, role) values (${id}, ${host.id}, 'host')`;
      await tx`insert into public.session_hosts (session_id, profile_id, role) values (${ended}, ${done.id}, 'co-host')`;
      await tx`insert into public.host_feedback (session_id, profile_id, experience, had_tensions) values (${ended}, ${done.id}, '{energizing}', false)`;

      await queueHostEmails(tx);
      await queueHostEmails(tx);
      // `clean` passes over sessions another test has locked, so their hosts' emails can be queued too.
      await keepOnly(tx, [host, done]);
      const sent = fakePostmark();
      expect(await sendDueEmails(tx, { token: "token", origin: ORIGIN })).toEqual({ sent: 2, dropped: 1, failed: 0 });
      const reminder = sent.find((e) => e.Subject === "Thank you for hosting Soon")!;
      expect(reminder.TextBody).toContain("Thank you for co-creating Limicon and hosting a session!");
      expect(reminder.TextBody).toContain(`${ORIGIN}/members/host/guidelines`);
      expect(reminder.TextBody).toMatch(/C[SD]T/);
      const thanks = sent.find((e) => e.Subject === "Thank you for hosting Ended")!;
      expect(thanks).toMatchObject({ To: host.email });
      expect(thanks.TextBody).toContain(`${ORIGIN}/members/feedback/host/${ended}`);
      expect(sent.some((e) => e.Subject.includes("Later") || e.Subject.includes("Liminal"))).toBe(false);

      // The cron runs every minute, so it looks at the same sessions again: nobody is emailed twice.
      await queueHostEmails(tx);
      await keepOnly(tx, [host, done]);
      expect(await sendDueEmails(tx, { token: "token", origin: ORIGIN })).toEqual({ sent: 0, dropped: 0, failed: 0 });
    });
  });

  test("someone who starts registering is asked a day later if they're still interested, unless they paid", async () => {
    await inRolledBackTransaction(async (tx) => {
      // The latest edition is the current one.
      const edition = await newEdition(tx, 9001);
      await tx`update public.editions set registration_open = true where id = ${edition}`;
      const people = await Promise.all(["Ada", "Bo", "Cy", "Di", "Flo"].map((n) => newAccount(tx, n)));
      const [stopped, leftStripe, ticketed, gone, finished] = people as [Account, Account, Account, Account, Account];
      const start = async () => { for (const p of people) await queueRegistrationNudge(tx, { userId: p.id, editionId: edition }); };
      await start();
      await start();
      const waits = await tx<{ hours: number }[]>`select extract(epoch from send_after - now())::int / 3600 as hours from public.email_outbox`;
      expect(waits.map((w) => w.hours)).toEqual([24, 24, 24, 24, 24]);
      await tx`insert into public.orders (edition_id, buyer_id, status, amount_cents) values (${edition}, ${leftStripe.id}, 'pending', 5000)`;
      await tx`insert into public.registrations (profile_id, edition_id, welcome_step) values (${leftStripe.id}, ${edition}, null), (${finished.id}, ${edition}, 'tour')`;
      await tx`insert into public.tickets (profile_id, edition_id, status, imported) values (${ticketed.id}, ${edition}, 'comp', true)`;
      await tx`update public.profiles set deactivated_at = now() where id = ${gone.id}`;

      const sent = fakePostmark();
      const send = () => sendDueEmails(tx, { token: "token", origin: ORIGIN });
      expect(await send()).toEqual({ sent: 0, dropped: 0, failed: 0 });
      await makeDue(tx);
      expect(await send()).toEqual({ sent: 2, dropped: 3, failed: 0 });
      expect(sent.map((e) => e.To).sort()).toEqual([stopped.email, leftStripe.email].sort());
      expect(sent[0]!.Subject).toBe("Still interested in Limicon 9001?");
      expect(sent[0]!.TextBody).toContain(`${ORIGIN}/tickets`);

      // Coming back after the queue has forgotten it doesn't ask again.
      await tx`delete from public.email_outbox`;
      await queueRegistrationNudge(tx, { userId: stopped.id, editionId: edition });
      expect(await queued(tx, stopped.id)).toEqual([]);

      // Nobody is asked once registration closes.
      const late = await newAccount(tx, "Ed");
      await queueRegistrationNudge(tx, { userId: late.id, editionId: edition });
      await tx`update public.editions set registration_open = false where id = ${edition}`;
      await makeDue(tx);
      expect(await send()).toEqual({ sent: 0, dropped: 1, failed: 0 });
    });
  });

  test("a ticket holder without a bio a day after registering is reminded once", async () => {
    await inRolledBackTransaction(async (tx) => {
      const edition = await newEdition(tx, 9003);
      const [waiting, comp, done, refunded] = await Promise.all(["Ada", "Bo", "Cy", "Di"].map((n) => newAccount(tx, n))) as [Account, Account, Account, Account];
      for (const [who, status] of [[waiting, "paid"], [comp, "comp"], [done, "paid"], [refunded, "paid"]] as const) {
        await tx`insert into public.registrations (profile_id, edition_id) values (${who.id}, ${edition})`;
        await tx`insert into public.tickets (profile_id, edition_id, status, imported) values (${who.id}, ${edition}, ${status}, true)`;
      }
      expect(await queued(tx, waiting.id)).toEqual([]);
      await tx`update public.registrations set welcome_step = 'tour' where edition_id = ${edition}`;
      const [wait] = await tx<{ hours: number }[]>`select extract(epoch from send_after - now())::int / 3600 as hours from public.email_outbox where profile_id = ${waiting.id}`;
      expect(wait!.hours).toBe(24);
      await tx`update public.profiles set bio = 'I garden.' where id = ${done.id}`;
      await tx`update public.tickets set status = 'refunded' where profile_id = ${refunded.id}`;

      const sent = fakePostmark();
      const send = () => sendDueEmails(tx, { token: "token", origin: ORIGIN });
      expect(await send()).toEqual({ sent: 0, dropped: 0, failed: 0 });
      await makeDue(tx);
      expect(await send()).toEqual({ sent: 2, dropped: 2, failed: 0 });
      expect(sent.map((e) => e.To).sort()).toEqual([waiting.email, comp.email].sort());
      expect(sent[0]!.Subject).toBe("One last step: your Limicon 9003 profile");
      expect(sent[0]!.TextBody).toContain("even before Limicon has started");
      expect(sent[0]!.TextBody).toContain(`${ORIGIN}/members/profile`);
      await tx`update public.registrations set updated_at = now(), welcome_step = 'done' where profile_id = ${waiting.id}`;
      expect(await queued(tx, waiting.id)).toEqual([]);
    });
  });

  test("someone who paid without an account is emailed a link to finish, until they connect or are refunded", async () => {
    await inRolledBackTransaction(async (tx) => {
      const edition = await newEdition(tx, 9004);
      const [guest] = await tx<{ id: string; secret: string }[]>`
        insert into public.guest_registrations (edition_id, first_name, last_name) values (${edition}, 'Ada', 'Lovelace') returning id, secret
      `;
      const [order] = await tx<{ id: string }[]>`insert into public.orders (edition_id, guest_id, status, amount_cents) values (${edition}, ${guest!.id}, 'pending', 5000) returning id`;
      await completeOrder(tx, { orderId: Number(order!.id), amountCents: 5000, sessionId: "cs_test_guest", payerEmail: "card@example.org" });
      const waits = await tx<{ minutes: number }[]>`select extract(epoch from send_after - now())::int / 60 as minutes from public.email_outbox where guest_id = ${guest!.id} order by 1`;
      expect(waits.map((w) => w.minutes)).toEqual([15, 1440]);

      const sent = fakePostmark();
      const send = () => sendDueEmails(tx, { token: "token", origin: ORIGIN });
      await tx`update public.email_outbox set send_after = now() where send_after < now() + interval '1 hour'`;
      expect(await send()).toEqual({ sent: 1, dropped: 0, failed: 0 });
      expect(sent[0]).toMatchObject({ To: "card@example.org", Subject: "One more step for your Limicon 9004 ticket" });
      expect(sent[0]!.TextBody).toContain(`${ORIGIN}/tickets?finish=${guest!.secret}`);
      await tx`update public.orders set status = 'refunded' where id = ${order!.id}`;
      await makeDue(tx);
      expect(await send()).toEqual({ sent: 0, dropped: 1, failed: 0 });
    });
  });

  test("ticket holders hear a week before Limicon that it's next week, once", async () => {
    await inRolledBackTransaction(async (tx) => {
      const edition = await newEdition(tx, 9002);
      const startsIn = (time: string) => tx`update public.editions set starts_at = now() + ${time}::interval, start_time_zone = 'America/Chicago' where id = ${edition}`;
      const [ada, bo, refunded] = await Promise.all(["Ada", "Bo", "Cy"].map((n) => newAccount(tx, n))) as [Account, Account, Account];
      await tx`insert into public.tickets (profile_id, edition_id, status, imported) values
        (${ada.id}, ${edition}, 'paid', true), (${bo.id}, ${edition}, 'comp', true), (${refunded.id}, ${edition}, 'refunded', true)`;
      await tx`update public.profiles set time_zone = 'Asia/Tokyo' where id = ${bo.id}`;
      const queue = async () => { await queueEventReminders(tx); await keepOnly(tx, [ada, bo, refunded]); };
      const sent = fakePostmark();
      const send = () => sendDueEmails(tx, { token: "token", origin: ORIGIN });

      await startsIn("7 days 1 hour");
      await queue();
      expect(await send()).toEqual({ sent: 0, dropped: 0, failed: 0 });
      await startsIn("6 days 23 hours");
      await queue();
      expect(await send()).toEqual({ sent: 2, dropped: 0, failed: 0 });
      await queue();
      expect(await send()).toEqual({ sent: 0, dropped: 0, failed: 0 });

      const toAda = sent.find((e) => e.To === ada.email)!;
      expect(toAda.Subject).toBe("Limicon 9002 is next week");
      expect(toAda.TextBody).toMatch(/We begin on .* C[SD]T\./);
      expect(toAda.TextBody).toContain(`${ORIGIN}/members/profile`);
      expect(toAda.TextBody).toContain(`${ORIGIN}/members/settings`);
      expect(toAda.TextBody).toContain("profile picture at the top right");
      expect(sent.find((e) => e.To === bo.email)!.TextBody).toMatch(/We begin on .* GMT\+9\./);
      expect(toAda.TextBody).not.toMatch(/\{[a-z ]+\}/);
    });
  });

  test("a member stopped on Postmark shows on Users, and resubscribing lifts what Postmark lets go and turns Settings back on", async () => {
    await inRolledBackTransaction(async (tx) => {
      const edition = await newEdition(tx, 2099);
      const member = await newAccount(tx, "Ada");
      await tx`update public.profiles set email_notify = '{}' where id = ${member.id}`;
      await tx`
        insert into public.email_unsubscribes (email, stream, reason)
        values (${member.email}, 'updates', 'unsubscribe'), (${member.email}, 'newsletters', 'spam'), (${member.email}, 'notifications', 'bounce')`;
      const filters = { ...readUserFilters(new URLSearchParams()), q: member.email };
      const [row] = (await listUsers(tx, edition, filters)).users;
      expect(row!.emailStopped).toEqual([
        { stream: "newsletters", reason: "spam" },
        { stream: "notifications", reason: "bounce" },
        { stream: "updates", reason: "unsubscribe" },
      ]);

      fakePostmark();
      const { lifted, left } = await resubscribe(tx, "token", member.email.toUpperCase());
      expect(lifted).toEqual([{ stream: "updates", reason: "unsubscribe" }]);
      // Spam never lifts; this fake Postmark refuses the bounce.
      expect(left.map((s) => s.stream)).toEqual(["newsletters", "notifications"]);
      const [settings] = await tx`select email_notify as notify from public.profiles where id = ${member.id}`;
      expect(settings!.notify).toEqual(["update_post"]);
    });
  });
});

const INCIDENT: IncidentAnswers = {
  contactBy: "phone",
  phone: "555 0100",
  occurredOn: "2027-03-20",
  occurredTime: "15:30",
  occurredZone: "America/Toronto",
  place: "other",
  placeOther: "On Miro",
  placeDetails: "It happened on the board",
  types: ["intimidation"],
  typesOther: null,
  affected: "me_and_others",
  affectedNames: "Ada",
  affectedRoles: ["participant"],
  othersNames: null,
  othersRoles: [],
  witnesses: null,
  description: "What happened, in full",
  leadUp: null,
  askedToStop: "continued",
  actionTaken: null,
  evidence: null,
  resolutionAttempted: "no",
  resolved: "no",
  preferences: ["talk_first"],
  comments: null,
  affectedMentions: [],
  othersMentions: [],
  witnessMentions: [],
  private: false,
  hiddenFrom: [],
};
