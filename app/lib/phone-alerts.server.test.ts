import { afterEach, expect, test, vi } from "vitest";

import { setUserRoles } from "./admin-roles.server";
import type { Db } from "./db.server";
import { addDiscussionComment, createDiscussion, editDiscussion, markSeen, setIgnored } from "./discussions.server";
import { queueTimedAlerts, saveAlertSettings } from "./admin-alerts.server";
import { createCommunityPost } from "./community.server";
import { keepDevice, queueUpdatePostPhones, removeDevice, saveDevice, sendTestAlert } from "./phone-alerts.server";
import { sendDuePhoneAlerts } from "./phone-alerts-send.server";
import { createTask } from "./tasks.server";
import { createPost } from "./updates.server";
import { clearTable, connectTestDb } from "./test-db";

// Runs against the local Supabase database from `npm run db:start`.
const { inRolledBackTransaction } = connectTestDb();
vi.setConfig({ testTimeout: 30_000 });

const sent: { endpoint: string; title: string; body: string; path: string }[] = [];
let answer: (endpoint: string) => "sent" | "gone" | "refused" | "retry" = () => "sent";
// Encryption and the push services themselves are web-push.server.test.ts's.
vi.mock("./web-push.server", () => ({
  readPushKey: async () => ({}),
  sendPush: async (_key: unknown, target: { endpoint: string }, message: string) => {
    const outcome = answer(target.endpoint);
    if (outcome === "sent") sent.push({ endpoint: target.endpoint, ...JSON.parse(message) });
    return outcome;
  },
}));
afterEach(() => {
  sent.length = 0;
  answer = () => "sent";
});

async function person(tx: Db, first: string, team: string | null = "organizing") {
  const [user] = await tx<{ id: string }[]>`
    insert into auth.users (id, email, aud, role) values (gen_random_uuid(), ${`${first.toLowerCase()}-${crypto.randomUUID()}@example.org`}, 'authenticated', 'authenticated') returning id`;
  await tx`update public.profiles set first_name = ${first}, last_name = 'Zq' where id = ${user!.id}`;
  await setUserRoles(tx, user!.id, ["full"], user!.id);
  await tx`update public.admin_permissions set teams = ${team ? [team] : []}::text[] where profile_id = ${user!.id}`;
  return user!.id;
}

async function signIn(tx: Db, userId: string) {
  const [session] = await tx<{ id: string }[]>`insert into auth.sessions (id, user_id, created_at, updated_at) values (gen_random_uuid(), ${userId}, now(), now()) returning id`;
  return { userId, sessionId: session!.id };
}

async function device(tx: Db, userId: string, name: string) {
  const viewer = await signIn(tx, userId);
  await saveDevice(tx, viewer, { endpoint: `https://push.test/${name}`, p256dh: "key", auth: "auth" });
  return viewer;
}

const say = (body: string, mentions: { id: string; name: string }[] = []) => ({ body, doc: null, imageKey: null, mentions });
/** Sends what's due, and gives each alert as "device: title". */
async function send(tx: Db) {
  sent.length = 0;
  await sendDuePhoneAlerts(tx, "key");
  return sent.map((s) => `${s.endpoint.split("/").pop()}: ${s.title}`).sort();
}

test("the Organizing Team's devices hear of each post and comment in Discussions, for the closest reason, before anyone changes Settings", async () => {
  await inRolledBackTransaction(async (tx) => {
    await clearTable(tx, "phone_alerts");
    const [ada, bo, cy] = [await person(tx, "Ada"), await person(tx, "Bo"), await person(tx, "Cy")];
    await device(tx, ada, "ada");
    await device(tx, bo, "bo-phone");
    await device(tx, bo, "bo-laptop");
    await device(tx, cy, "cy");

    const post = await createDiscussion(tx, ada, say("Which\n hall?"));
    expect(await send(tx)).toEqual(["bo-laptop: Ada Zq posted in Discussions", "bo-phone: Ada Zq posted in Discussions", "cy: Ada Zq posted in Discussions"]);
    expect(sent[0]).toMatchObject({ body: "“Which hall?”", path: `/admin/discussions?post=${post}` });
    // Once each.
    expect(await send(tx)).toEqual([]);

    const comment = (await addDiscussionComment(tx, bo, { ...say("@Cy Zq?", [{ id: cy, name: "Cy Zq" }]), postId: post, parentId: null }))!;
    expect(await send(tx)).toEqual(["ada: Bo Zq answered you in Discussions", "cy: Bo Zq tagged you in Discussions"]);

    // An edit tells only those it newly tags.
    await editDiscussion(tx, bo, "comment", comment, say("@Cy Zq @Ada Zq?", [{ id: cy, name: "Cy Zq" }, { id: ada, name: "Ada Zq" }]));
    expect(await send(tx)).toEqual(["ada: Bo Zq tagged you in Discussions"]);

    // Ignoring silences a post but for tags by name.
    await setIgnored(tx, cy, post, true);
    await addDiscussionComment(tx, ada, { ...say("Big one"), postId: post, parentId: null });
    expect(await send(tx)).toEqual(["bo-laptop: Ada Zq commented in Discussions", "bo-phone: Ada Zq commented in Discussions"]);
    await addDiscussionComment(tx, ada, { ...say("@Cy Zq", [{ id: cy, name: "Cy Zq" }]), postId: post, parentId: null });
    expect(await send(tx)).toContain("cy: Ada Zq tagged you in Discussions");
  });
});

test("nothing goes to someone who has seen it, signed out, left the team or was deactivated", async () => {
  await inRolledBackTransaction(async (tx) => {
    await clearTable(tx, "phone_alerts");
    const ada = await person(tx, "Ada");
    const [seen, out, left, gone, stays] = [await person(tx, "Seen"), await person(tx, "Out"), await person(tx, "Left"), await person(tx, "Gone"), await person(tx, "Stays")];
    await device(tx, seen, "seen");
    const signedOut = await device(tx, out, "out");
    await device(tx, left, "left");
    await device(tx, gone, "gone");
    await device(tx, stays, "stays");
    await device(tx, await person(tx, "Tess", "tech"), "tess");

    const post = await createDiscussion(tx, ada, say("Hello"));
    await markSeen(tx, seen, [post], new Date(Date.now() + 1000));
    await tx`delete from auth.sessions where id = ${signedOut.sessionId}`;
    await tx`update public.admin_permissions set teams = '{tech}' where profile_id = ${left}`;
    await tx`update public.profiles set deactivated_at = now() where id = ${gone}`;
    expect(await send(tx)).toEqual(["stays: Ada Zq posted in Discussions"]);

    // Signing in again on the same device brings its alerts back.
    const again = await signIn(tx, out);
    expect(await keepDevice(tx, again, "https://push.test/out")).toBe(true);
    await createDiscussion(tx, ada, say("Again"));
    expect(await send(tx)).toContain("out: Ada Zq posted in Discussions");
  });
});

test("a device belongs to one person, is forgotten once gone, and a failed alert is tried again", async () => {
  await inRolledBackTransaction(async (tx) => {
    await clearTable(tx, "phone_alerts");
    const [ada, bo, cy] = [await person(tx, "Ada"), await person(tx, "Bo"), await person(tx, "Cy")];
    const bos = await device(tx, bo, "shared");
    // What was waiting for Bo doesn't reach Cy, who turns alerts on in the same browser.
    await createDiscussion(tx, ada, say("For Bo"));
    await device(tx, cy, "shared");
    expect(await send(tx)).toEqual([]);
    expect(await keepDevice(tx, bos, "https://push.test/shared")).toBe(false);
    await removeDevice(tx, bo, "https://push.test/shared");
    expect(await sendTestAlert(tx, bo, "https://push.test/shared", "key")).toBe("gone");
    expect(await sendTestAlert(tx, cy, "https://push.test/shared", "key")).toBe("sent");

    await createDiscussion(tx, ada, say("Try again"));
    answer = () => "retry";
    expect(await send(tx)).toEqual([]);
    answer = () => "sent";
    // It waits a minute first.
    expect(await send(tx)).toEqual([]);
    await tx`update public.phone_alerts set send_after = now()`;
    expect(await send(tx)).toEqual(["shared: Ada Zq posted in Discussions"]);

    await createDiscussion(tx, ada, say("Gone"));
    answer = () => "gone";
    await send(tx);
    expect(await tx`select 1 from public.phone_alert_devices where profile_id = ${cy}`).toHaveLength(0);
  });
});

test("members hear of what they ticked for their phone, at once, whatever they chose by email", async () => {
  await inRolledBackTransaction(async (tx) => {
    await clearTable(tx, "phone_alerts");
    const [ada, bo, cy] = [await person(tx, "Ada", null), await person(tx, "Bo", null), await person(tx, "Cy", null)];
    await device(tx, bo, "bo");
    await device(tx, cy, "cy");
    await tx`update public.profiles set email_notifications = false where id = ${bo}`;
    await tx`update public.profiles set phone_notify = '{reply}' where id = ${cy}`;
    const both = [{ id: bo, name: "Bo Zq" }, { id: cy, name: "Cy Zq" }];

    const post = await createCommunityPost(tx, { authorId: ada, body: "Hi @Bo Zq @Cy Zq", imageKey: null, mentions: both });
    expect(await send(tx)).toEqual(["bo: Ada Zq mentioned you in Community Discussions"]);
    expect(sent[0]).toMatchObject({ body: "Hi @Bo Zq @Cy Zq", path: `/members/community?post=${post}` });
    expect(await send(tx)).toEqual([]);

    // Read in the app, or turned off, before it could be sent.
    await createCommunityPost(tx, { authorId: ada, body: "Again @Bo Zq", imageKey: null, mentions: both });
    await tx`update public.notifications set read_at = now() where recipient_id = ${bo}`;
    expect(await send(tx)).toEqual([]);

    // Everyone with a role can open Announcements; the author isn't told.
    const news = await createPost(tx, { authorId: ada, title: "Doors open", body: { type: "doc", content: [] } as never, template: null });
    await device(tx, ada, "ada");
    await queueUpdatePostPhones(tx, { postId: news, editionId: null, authorId: ada });
    expect(await send(tx)).toEqual(["bo: New post in Announcements"]);
    expect(sent[0]).toMatchObject({ body: "Doors open", path: `/members/updates#post-${news}` });
  });
});

test("the console's phone choices are apart from its emails, scheduled ones included", async () => {
  await inRolledBackTransaction(async (tx) => {
    await clearTable(tx, "phone_alerts");
    await clearTable(tx, "admin_email_settings");
    const [ada, bo, cy] = [await person(tx, "Ada"), await person(tx, "Bo"), await person(tx, "Cy")];
    await device(tx, bo, "bo");
    await device(tx, cy, "cy");
    await saveAlertSettings(tx, bo, { scheduled: true, alerts: [], phone: ["task_assigned", "ticket_sold", "task_due"], times: [540] }, "UTC");
    await saveAlertSettings(tx, cy, { scheduled: false, alerts: ["task_assigned"], phone: [], times: [] }, "UTC");

    const task = await createTask(tx, ada, { title: "Book the hall", people: [bo, cy], dueOn: null });
    expect(await send(tx)).toEqual(["bo: Ada Zq gave you a task"]);
    expect(sent[0]).toMatchObject({ body: "Book the hall", path: `/admin/tasks/${task}` });
    // Discussions was unticked, so it's quiet too.
    await createDiscussion(tx, ada, say("Hello"));
    expect(await send(tx)).toEqual([]);

    const [edition] = await tx<{ id: number }[]>`insert into public.editions (year) values (2190) returning id`;
    const buyer = await person(tx, "Dee", null);
    await tx`insert into public.tickets (edition_id, profile_id, status) values (${edition!.id}, ${buyer}, 'paid')`;
    expect(await send(tx)).toEqual(["bo: Dee Zq bought a ticket"]);
  });
});

test("a task due today reaches a phone once, however often the cron looks", async () => {
  await inRolledBackTransaction(async (tx) => {
    await clearTable(tx, "phone_alerts");
    await clearTable(tx, "admin_email_settings");
    const ada = await person(tx, "Ada");
    await device(tx, ada, "ada");
    // A zone where it's between 9:00 and noon now.
    const [zone] = await tx<{ name: string; today: string }[]>`
      select name, (now() at time zone name)::date::text as today from pg_timezone_names
      where name like 'Etc/GMT%' and (now() at time zone name)::time between '09:01' and '11:30' limit 1`;
    await tx`update public.profiles set time_zone = ${zone!.name} where id = ${ada}`;
    await saveAlertSettings(tx, ada, { scheduled: false, alerts: [], phone: ["task_due"], times: [] }, "UTC");
    await createTask(tx, ada, { title: "Print signs", people: [ada], dueOn: zone!.today });
    await queueTimedAlerts(tx);
    expect(await send(tx)).toEqual(["ada: A task of yours is due today"]);
    await queueTimedAlerts(tx);
    expect(await send(tx)).toEqual([]);
  });
});
