import { afterEach, describe, expect, test, vi } from "vitest";

import type { AlertKey } from "./admin-alerts";
import { getAlertSettings, queueTimedAlerts, saveAlertSettings } from "./admin-alerts.server";
import { setUserRoles } from "./admin-roles.server";
import type { Db } from "./db.server";
import { queueTensionAlert, sendDueEmails } from "./email-outbox.server";
import { createComposedThread, createContactThread, reassign, recordForward, saveTopicWatchers } from "./inbox.server";
import type { IncidentAnswers } from "./incidents";
import { submitIncident } from "./incidents.server";
import { addComment, completeTask, createTask, updateTask } from "./tasks.server";
import { clearTable, connectTestDb, takeOutbox } from "./test-db";

// Runs against the local Supabase database from `npm run db:start`.
const { inRolledBackTransaction } = connectTestDb();
const ORIGIN = "https://limicon.test";
vi.setConfig({ testTimeout: 30_000 });
afterEach(() => vi.unstubAllGlobals());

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

async function clean(tx: Db) {
  await takeOutbox(tx);
  await clearTable(tx, "admin_email_settings");
}

async function person(tx: Db, first: string, role: string | null = "full") {
  const email = `${first.toLowerCase()}-${crypto.randomUUID()}@example.org`;
  const [user] = await tx<{ id: string }[]>`
    insert into auth.users (id, email, aud, role) values (gen_random_uuid(), ${email}, 'authenticated', 'authenticated') returning id`;
  await tx`update public.profiles set first_name = ${first}, time_zone = null where id = ${user!.id}`;
  if (role) await setUserRoles(tx, user!.id, [role], user!.id);
  return { id: user!.id, email, viewer: { id: user!.id, isAdmin: role === "full", canInbox: true } };
}

const wants = (tx: Db, id: string, ...alerts: AlertKey[]) => saveAlertSettings(tx, id, { scheduled: false, alerts, times: [] }, "America/Toronto");

/** Sends what's queued through a stand-in for Postmark, and answers it as [who, subject]. */
async function deliver(tx: Db) {
  const sent: { To: string; Subject: string; TextBody: string }[] = [];
  vi.stubGlobal("fetch", vi.fn(async (_url: string, init: { body: string }) => {
    sent.push(JSON.parse(init.body));
    return new Response(JSON.stringify({ MessageID: crypto.randomUUID() }));
  }));
  await sendDueEmails(tx, { token: "t", origin: ORIGIN });
  return sent;
}
const subjects = (sent: { To: string; Subject: string }[]) => sent.map((e) => `${e.To.split("-")[0]}: ${e.Subject}`).sort();

describe("emails as things happen", () => {
  test("tell each person only what they asked for, about what others did with tasks", async () => {
    await inRolledBackTransaction(async (tx) => {
      await clean(tx);
      const [ada, bo, cy] = [await person(tx, "Ada"), await person(tx, "Bo"), await person(tx, "Cy")];
      await wants(tx, ada.id, "task_assigned", "task_completed", "task_comment");
      await wants(tx, bo.id, "task_assigned", "task_tagged", "task_comment");
      // Cy has chosen nothing.
      const task = await createTask(tx, ada.id, { title: "Book the hall", people: [ada.id, bo.id, cy.id], dueOn: null });
      let sent = await deliver(tx);
      expect(subjects(sent)).toEqual(["bo: Ada gave you a task"]);
      expect(sent[0]!.TextBody).toContain("Book the hall");
      expect(sent[0]!.TextBody).toContain(`${ORIGIN}/admin/tasks/${task}`);

      // Saving it unchanged gives it to nobody new.
      await updateTask(tx, task, ada.viewer, { title: "Book the hall", people: [ada.id, bo.id, cy.id], dueOn: null });
      await addComment(tx, task, cy.viewer, "@Bo can you?", [{ id: bo.id, name: "Bo" }]);
      sent = await deliver(tx);
      // Bo is tagged, so he isn't also told there was a comment.
      expect(subjects(sent)).toEqual(["ada: Cy commented on the task “Book the hall”", "bo: Cy tagged you on the task “Book the hall”"]);

      await completeTask(tx, task, bo.viewer);
      expect(subjects(await deliver(tx))).toEqual(["ada: Bo completed a task you added"]);
    });
  });

  test("tell everyone on a team given a task or tagged, once each", async () => {
    await inRolledBackTransaction(async (tx) => {
      await clean(tx);
      const [ada, bo, cy] = [await person(tx, "Ada"), await person(tx, "Bo"), await person(tx, "Cy")];
      await tx`update public.admin_permissions set teams = '{tech}' where profile_id = any (${[ada.id, bo.id]}::uuid[])`;
      for (const who of [ada, bo, cy]) await wants(tx, who.id, "task_assigned", "task_tagged", "task_comment");
      const task = await createTask(tx, ada.id, { title: "Fix the site", people: [bo.id], teams: ["tech"], dueOn: null });
      expect(subjects(await deliver(tx))).toEqual(["bo: Ada gave you a task"]);
      await updateTask(tx, task, ada.viewer, { title: "Fix the site", people: [cy.id], teams: ["tech"], dueOn: null });
      expect(subjects(await deliver(tx))).toEqual(["cy: Ada gave you a task"]);
      await addComment(tx, task, ada.viewer, "@Tech Team?", [{ id: "tech", name: "Tech Team" }]);
      expect(subjects(await deliver(tx))).toEqual(["bo: Ada tagged you on the task “Fix the site”", "cy: Ada commented on the task “Fix the site”"]);
    });
  });

  test("cover the inbox, reports and hosts, and never what's hidden from someone", async () => {
    await inRolledBackTransaction(async (tx) => {
      await clean(tx);
      await tx`insert into public.admin_roles (key, name, privileges) values ('mail_test', 'Mail test', '{inbox}')`;
      const [ada, bo, cy] = [await person(tx, "Ada"), await person(tx, "Bo"), await person(tx, "Cy", "mail_test")];
      const every: AlertKey[] = ["inbox_new", "inbox_handed", "incident_new", "host_support"];
      for (const p of [ada, bo, cy]) await wants(tx, p.id, ...every);
      await saveTopicWatchers(tx, [{ topic: "tech", profileId: bo.id }, { topic: "tech", profileId: cy.id }, { topic: "tickets", profileId: ada.id }]);

      const { id } = await createContactThread(tx, { name: "Dee", email: "dee@example.org", subject: "tech", message: "Help" }, null);
      expect(subjects(await deliver(tx))).toEqual(["bo: New email from Dee", "cy: New email from Dee"]);
      await reassign(tx, id, ada.id, bo.id);
      expect(subjects(await deliver(tx))).toEqual(["ada: Bo handed you an email from Dee"]);

      // An Admin email forwarded to someone without the role says nothing.
      const secret = await createComposedThread(tx, ada.id, { to: "x@example.org", subject: "Budget", topic: "admin", body: "Hi", bodyRich: null });
      await tx`update public.inbox_threads set replied_at = null, read_at = null where id = ${secret.id}`;
      await recordForward(tx, secret.id, ada.id, { profileId: cy.id }, "");
      await recordForward(tx, secret.id, ada.id, { profileId: bo.id }, "");
      expect(subjects(await deliver(tx))).toEqual(["bo: Ada handed you an email from x@example.org"]);

      const reporter = await person(tx, "Rae", null);
      await submitIncident(tx, reporter.id, { ...INCIDENT, hiddenFrom: [bo.id] });
      const incident = (await deliver(tx)).filter((e) => e.To !== "team@limicon.org");
      expect(subjects(incident)).toEqual(["ada: A member filed an incident report"]);
      expect(incident[0]!.TextBody).not.toContain(INCIDENT.description);

      const [edition] = await tx<{ id: string }[]>`insert into public.editions (year) values (2091) returning id`;
      const [session] = await tx<{ id: string }[]>`
        insert into public.sessions (edition_id, title, time_zone, session_types, starts_at, ends_at, published)
        values (${edition!.id}, 'Listening', 'UTC', '{dialog}', now() - interval '2 hours', now() - interval '1 hour', true) returning id`;
      await queueTensionAlert(tx, { sessionId: session!.id, hostId: reporter.id });
      const support = (await deliver(tx)).filter((e) => e.To !== "team@limicon.org");
      // Cy's role opens the inbox, not hosts' feedback.
      expect(subjects(support)).toEqual(["ada: Rae reported tension or asked for support", "bo: Rae reported tension or asked for support"]);
    });
  });

  test("aren't sent once someone changes their mind, loses the role, or it's dealt with", async () => {
    await inRolledBackTransaction(async (tx) => {
      await clean(tx);
      const [ada, bo] = [await person(tx, "Ada"), await person(tx, "Bo")];
      await wants(tx, bo.id, "task_assigned");
      const add = () => createTask(tx, ada.id, { title: "T", people: [bo.id], dueOn: null });
      const done = await add();
      await completeTask(tx, done, bo.viewer);
      await add();
      await wants(tx, bo.id);
      expect(await deliver(tx)).toEqual([]);
      await wants(tx, bo.id, "task_assigned");
      await add();
      await tx`delete from public.admin_permissions where profile_id = ${bo.id}`;
      expect(await deliver(tx)).toEqual([]);
    });
  });
});

describe("emails by the clock", () => {
  /** A time of day `minutes` from now in UTC, as minutes after midnight. */
  const at = async (tx: Db, minutes: number) => {
    const [row] = await tx<{ m: number }[]>`select (extract(epoch from date_trunc('minute', (now() at time zone 'UTC') + make_interval(mins => ${minutes}))::time) / 60)::int as m`;
    return row!.m;
  };

  test("a scheduled update comes once at its time, with everything that needs them, and not when nothing does", async () => {
    await inRolledBackTransaction(async (tx) => {
      await clean(tx);
      // A role without reports or the inbox, so what's waiting in the local database isn't counted.
      await tx`insert into public.admin_roles (key, name, privileges) values ('web_test', 'Web test', '{website}')`;
      const [ada, bo] = [await person(tx, "Ada", "web_test"), await person(tx, "Bo", "web_test")];
      const times = [await at(tx, -5), await at(tx, 60)].sort((a, b) => a - b);
      await saveAlertSettings(tx, ada.id, { scheduled: true, alerts: ["task_assigned"], times }, "UTC");
      await saveAlertSettings(tx, bo.id, { scheduled: true, alerts: [], times }, "UTC");
      expect(await getAlertSettings(tx, ada.id)).toEqual({ scheduled: true, alerts: ["task_assigned"], times });

      const task = await createTask(tx, bo.id, { title: "Book the hall", people: [ada.id], dueOn: "2020-01-01" });
      await addComment(tx, task, { ...bo.viewer, isAdmin: true }, "@Ada please", [{ id: ada.id, name: "Ada" }]);
      // A time that had passed when they saved waits for tomorrow, and scheduling replaces the email for each thing.
      await queueTimedAlerts(tx);
      expect(await deliver(tx)).toEqual([]);

      await tx`update public.admin_email_settings set last_update_at = now() - interval '1 day'`;
      await queueTimedAlerts(tx);
      await queueTimedAlerts(tx);
      const sent = await deliver(tx);
      // Bo has nothing waiting, so he gets nothing.
      expect(subjects(sent)).toEqual(["ada: Your Limicon update: 2 things need you"]);
      expect(sent[0]!.TextBody).toContain("Book the hall (overdue)");
      expect(sent[0]!.TextBody).toContain("Bo on Book the hall");
      await queueTimedAlerts(tx);
      expect(await deliver(tx)).toEqual([]);

      // A time missed long ago is skipped.
      await saveAlertSettings(tx, ada.id, { scheduled: true, alerts: [], times: [await at(tx, -180)] }, "UTC");
      await tx`update public.admin_email_settings set last_update_at = now() - interval '1 day'`;
      await queueTimedAlerts(tx);
      expect(await deliver(tx)).toEqual([]);
    });
  });

  test("a task due today, hers or her team's, is emailed once, in the morning where they are", async () => {
    await inRolledBackTransaction(async (tx) => {
      await clean(tx);
      const ada = await person(tx, "Ada");
      // A zone where it's between 9 and 12 now, and one where it isn't.
      const [morning] = await tx<{ name: string; day: string }[]>`
        select name, to_char(now() at time zone name, 'YYYY-MM-DD') as day from pg_timezone_names
        where name like 'Etc/GMT%' and (now() at time zone name)::time >= '09:00' and (now() at time zone name)::time < '12:00' limit 1`;
      const [evening] = await tx<{ name: string }[]>`
        select name from pg_timezone_names where name like 'Etc/GMT%' and (now() at time zone name)::time >= '13:00' limit 1`;
      await wants(tx, ada.id, "task_due");
      await createTask(tx, ada.id, { title: "Call the venue", people: [ada.id], dueOn: morning!.day });
      await tx`update public.admin_permissions set teams = '{tech}' where profile_id = ${ada.id}`;
      await createTask(tx, ada.id, { title: "Fix the site", people: [], teams: ["tech"], dueOn: morning!.day });
      await tx`update public.profiles set time_zone = ${evening!.name} where id = ${ada.id}`;
      await queueTimedAlerts(tx);
      expect(await deliver(tx)).toEqual([]);
      await tx`update public.profiles set time_zone = ${morning!.name} where id = ${ada.id}`;
      await queueTimedAlerts(tx);
      await queueTimedAlerts(tx);
      expect(subjects(await deliver(tx))).toEqual(["ada: A task of yours is due today", "ada: A task of yours is due today"]);
      await queueTimedAlerts(tx);
      expect(await deliver(tx)).toEqual([]);
    });
  });
});
