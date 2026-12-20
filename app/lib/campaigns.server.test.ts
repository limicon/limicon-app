import { describe, expect, test, vi } from "vitest";

import { getAutomationText, lastSent, resetAutomationText, saveAutomationText } from "./automations.server";
import { findAutomation } from "./automations";
import {
  audienceRecipients,
  createCampaignTemplate,
  deleteCampaignTemplate,
  emailStats,
  linkClicks,
  listCampaigns,
  listCampaignTemplates,
  sendCampaign,
  updateCampaignTemplate,
} from "./campaigns.server";
import type { Db } from "./db.server";
import { readTracking } from "./email-tracking";
import { recordTracking } from "./email-tracking.server";
import { plainToRichText } from "./rich-text";
import { connectTestDb } from "./test-db";

// Runs against the local Supabase database from `npm run db:start`.
const { inRolledBackTransaction } = connectTestDb();

async function newAccount(tx: Db, firstName: string | null = "Pat") {
  const email = `campaign-test-${crypto.randomUUID()}@example.org`;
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

const emails = (list: { email: string }[]) => list.map((r) => r.email).sort();

describe("campaign groups", () => {
  test("hold this Limicon's ticket holders and hosts, past attendees, and leave out unsubscribed and deactivated people", async () => {
    await inRolledBackTransaction(async (tx) => {
      const past = await newEdition(tx, 2091);
      const now = await newEdition(tx, 2092);
      const [holder, comp, refunded, earlier, both, gone, host, unsubscribed] = await Promise.all(
        ["Holder", "Comp", "Refunded", "Earlier", "Both", "Gone", "Host", "Quiet"].map((n) => newAccount(tx, n)),
      );
      for (const [who, edition, status] of [
        [holder, now, "paid"], [comp, now, "comp"], [refunded, now, "refunded"], [earlier, past, "paid"],
        [both, past, "paid"], [both, now, "paid"], [gone, now, "paid"], [unsubscribed, now, "paid"],
      ] as const) {
        await tx`insert into public.tickets (profile_id, edition_id, status) values (${who!.id}, ${edition}, ${status})`;
      }
      await tx`update public.profiles set deactivated_at = now() where id = ${gone!.id}`;
      await tx`insert into public.email_unsubscribes (email, reason) values (${unsubscribed!.email}, 'unsubscribe')`;
      const [session] = await tx<{ id: string }[]>`
        insert into public.sessions (edition_id, title, time_zone, session_types, starts_at, ends_at, published)
        values (${now}, 'Circle', 'UTC', '{dialog}', '2099-03-10T15:00Z', '2099-03-10T16:00Z', true) returning id`;
      await tx`insert into public.session_hosts (session_id, profile_id, role) values (${session!.id}, ${host!.id}, 'host')`;

      const holders = await audienceRecipients(tx, "ticket_holders", now);
      expect(emails(holders)).toEqual(emails([holder!, comp!, both!]));
      expect(holders.find((r) => r.email === holder!.email)).toEqual({ email: holder!.email, profileId: holder!.id, firstName: "Holder" });
      expect(emails(await audienceRecipients(tx, "hosts", now))).toEqual([host!.email]);
      const pastPeople = emails(await audienceRecipients(tx, "past_attendees", now));
      expect(pastPeople).toContain(earlier!.email);
      expect(pastPeople).not.toContain(both!.email);
      const members = emails(await audienceRecipients(tx, "members", now));
      expect(members).toContain(host!.email);
      expect(members).not.toContain(gone!.email);
      expect(members).not.toContain(unsubscribed!.email);
      expect(await audienceRecipients(tx, "ticket_holders", null)).toEqual([]);
    });
  });

  test("the mailing list uses a member's first name, or the first word of the name given", async () => {
    await inRolledBackTransaction(async (tx) => {
      const member = await newAccount(tx, "Mae");
      await tx`insert into public.contacts (email, name, source) values (${member.email}, 'Someone Else', 'signup'), ('campaign-list@example.org', 'Lin Ng', 'signup')`;
      const list = await audienceRecipients(tx, "mailing_list", null);
      expect(list.find((r) => r.email === member.email)).toMatchObject({ profileId: member.id, firstName: "Mae" });
      expect(list.find((r) => r.email === "campaign-list@example.org")).toEqual({ email: "campaign-list@example.org", profileId: null, firstName: "Lin" });
    });
  });
});

describe("campaign templates", () => {
  test("save once per name, update only one's own unless admin, and delete", async () => {
    await inRolledBackTransaction(async (tx) => {
      const [me, other] = [await newAccount(tx), await newAccount(tx)];
      const body = plainToRichText("Hi");
      const id = await createCampaignTemplate(tx, { userId: me.id, name: "Spring news", subject: "Spring", body });
      expect(id).toBeTruthy();
      expect(await createCampaignTemplate(tx, { userId: me.id, name: "spring NEWS", subject: "", body })).toBeNull();
      expect(await updateCampaignTemplate(tx, id!, { userId: other.id, isAdmin: false, subject: "x", body })).toBe(false);
      expect(await updateCampaignTemplate(tx, id!, { userId: other.id, isAdmin: true, subject: "Summer", body })).toBe(true);
      const mine = (await listCampaignTemplates(tx, { userId: me.id, isAdmin: false })).find((t) => t.id === id);
      expect(mine).toMatchObject({ name: "Spring news", subject: "Summer", canUpdate: true });
      expect(await deleteCampaignTemplate(tx, id!)).toBe(true);
    });
  });
});

describe("sending and tracking", () => {
  test("sends in batches, keeps each email's id, sends a page's campaign once, and counts what Postmark reports", async () => {
    await inRolledBackTransaction(async (tx) => {
      const sender = await newAccount(tx, "Sender");
      const recipients = [
        { email: "campaign-a@example.org", profileId: null, firstName: "A" },
        { email: "campaign-b@example.org", profileId: null, firstName: null },
        { email: "campaign-c@example.org", profileId: null, firstName: "C" },
      ];
      const send = vi.fn(async (_token: string, stream: string, messages: { To: string }[]) => {
        expect(stream).toBe("newsletters");
        return messages.map((m) => (m.To === "campaign-c@example.org" ? { ErrorCode: 406, Message: "Inactive recipient" } : { ErrorCode: 0, Message: "OK", MessageID: `msg-${m.To}` }));
      });
      const campaign = {
        id: crypto.randomUUID(),
        audience: "members" as const,
        audienceLabel: "Everyone with an account",
        because: "Because.",
        templateId: null,
        subject: "Hello {first name}",
        body: plainToRichText("Hi {first name}, see https://limicon.org"),
        sentBy: sender.id,
        origin: "https://limicon.org",
      };
      expect(await sendCampaign(tx, "token", campaign, recipients, send as never)).toEqual({ sent: 2, failed: 1 });
      expect(await sendCampaign(tx, "token", campaign, recipients, send as never)).toBeNull();
      expect(send).toHaveBeenCalledTimes(1);

      for (const post of [
        { RecordType: "Delivery", MessageID: "msg-campaign-a@example.org" },
        { RecordType: "Open", MessageID: "msg-campaign-a@example.org", ReceivedAt: "2099-01-01T00:00:00Z" },
        { RecordType: "Open", MessageID: "msg-campaign-a@example.org", ReceivedAt: "2099-01-01T00:00:00Z" },
        { RecordType: "Click", MessageID: "msg-campaign-a@example.org", OriginalLink: "https://limicon.org", ReceivedAt: "2099-01-01T00:01:00Z" },
        { RecordType: "Click", MessageID: "msg-campaign-b@example.org", OriginalLink: "https://limicon.org", ReceivedAt: "2099-01-01T00:02:00Z" },
        { RecordType: "SubscriptionChange", MessageID: "msg-campaign-b@example.org", Recipient: "campaign-b@example.org", MessageStream: "newsletters", SuppressSending: true, SuppressionReason: "ManualSuppression" },
        { RecordType: "Open", MessageID: "someone-elses" },
      ]) {
        await recordTracking(tx, readTracking(post)!);
      }
      const where = tx`s.campaign_id = ${campaign.id}`;
      expect(await emailStats(tx, where)).toEqual({ sent: 2, failed: 1, delivered: 1, opened: 2, clicked: 2, bounced: 0, spam: 0, unsubscribed: 1 });
      expect(await linkClicks(tx, tx`s.campaign_id = ${campaign.id}`)).toEqual([{ link: "https://limicon.org", people: 2 }]);
      expect((await listCampaigns(tx)).find((c) => c.id === campaign.id)).toMatchObject({ subject: "Hello {first name}", sentBy: "Sender", stats: { sent: 2, unsubscribed: 1 } });

      const [left] = await tx`select reason, campaign_id from public.email_unsubscribes where email = 'campaign-b@example.org'`;
      expect(left).toEqual({ reason: "unsubscribe", campaign_id: campaign.id });
      await recordTracking(tx, readTracking({ RecordType: "SubscriptionChange", Recipient: "campaign-b@example.org", MessageStream: "newsletters", SuppressSending: false })!);
      expect(await tx`select 1 from public.email_unsubscribes where email = 'campaign-b@example.org'`).toHaveLength(0);
    });
  });
});

describe("automation wording", () => {
  test("starts as built, saves edits, and resets", async () => {
    await inRolledBackTransaction(async (tx) => {
      const admin = await newAccount(tx, "Editor");
      const automation = findAutomation("ticket_confirmation")!;
      // Starts from the built wording, whatever the database holds.
      await resetAutomationText(tx, automation.key);
      await tx`delete from public.email_sends where automation = ${automation.key}`;
      expect(await getAutomationText(tx, automation)).toMatchObject({ subject: automation.subject, edited: false });
      await saveAutomationText(tx, automation.key, { subject: "Welcome, {first name}", body: plainToRichText("Yay"), userId: admin.id });
      expect(await getAutomationText(tx, automation)).toMatchObject({ subject: "Welcome, {first name}", body: plainToRichText("Yay"), edited: true, updatedBy: "Editor" });
      await resetAutomationText(tx, automation.key);
      expect((await getAutomationText(tx, automation)).edited).toBe(false);
      expect((await lastSent(tx)).get(automation.key)).toBeUndefined();
    });
  });
});
