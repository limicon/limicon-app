import { describe, expect, test } from "vitest";

import { readTracking } from "./email-tracking";

describe("Postmark's tracking posts", () => {
  test("opens, clicks, deliveries and bounces become events on their email", () => {
    expect(readTracking({ RecordType: "Open", MessageID: "m1", ReceivedAt: "2027-01-01T00:00:00Z" })).toEqual({
      messageId: "m1",
      event: { kind: "open", at: new Date("2027-01-01T00:00:00Z"), link: null },
      list: null,
      turnOff: null,
    });
    expect(readTracking({ RecordType: "Click", MessageID: "m1", OriginalLink: "https://limicon.org/x" })?.event).toMatchObject({ kind: "click", link: "https://limicon.org/x" });
    expect(readTracking({ RecordType: "Delivery", MessageID: "m1" })?.event?.kind).toBe("delivery");
    expect(readTracking({ RecordType: "Bounce", MessageID: "m1" })?.event?.kind).toBe("bounce");
    expect(readTracking({ RecordType: "SpamComplaint", MessageID: "m1" })?.event?.kind).toBe("spam");
    expect(readTracking({ RecordType: "Inbound" })).toBeNull();
  });

  test("an unsubscribe from a campaign counts on its email and takes the address off campaigns", () => {
    expect(
      readTracking({ RecordType: "SubscriptionChange", MessageID: "m1", Recipient: " Ada@Example.org", MessageStream: "newsletters", SuppressSending: true, SuppressionReason: "ManualSuppression", ChangedAt: "2027-01-02T00:00:00Z" }),
    ).toEqual({
      messageId: "m1",
      event: { kind: "unsubscribe", at: new Date("2027-01-02T00:00:00Z"), link: null },
      list: { action: "remove", email: "ada@example.org", stream: "newsletters", reason: "unsubscribe" },
      turnOff: null,
    });
  });

  test("a hard bounce stops a stream without counting an unsubscribe; each stream is recorded on its own", () => {
    expect(readTracking({ RecordType: "SubscriptionChange", MessageID: "m1", Recipient: "a@b.c", MessageStream: "newsletters", SuppressSending: true, SuppressionReason: "HardBounce" })).toMatchObject({
      event: null,
      list: { action: "remove", reason: "bounce" },
    });
    expect(readTracking({ RecordType: "SubscriptionChange", Recipient: "a@b.c", MessageStream: "notifications", SuppressSending: true, SuppressionReason: "ManualSuppression" })?.list)
      .toEqual({ action: "remove", email: "a@b.c", stream: "notifications", reason: "unsubscribe" });
    expect(readTracking({ RecordType: "SubscriptionChange", Recipient: "a@b.c", MessageStream: "outbound", SuppressSending: true, SuppressionReason: "HardBounce" })?.list).toBeNull();
  });

  test("resubscribing puts the address back", () => {
    expect(readTracking({ RecordType: "SubscriptionChange", MessageID: null, Recipient: "a@b.c", MessageStream: "newsletters", SuppressSending: false })).toEqual({
      messageId: null,
      event: null,
      list: { action: "restore", email: "a@b.c", stream: "newsletters" },
      turnOff: null,
    });
  });

  test("Postmark stopping Announcements or notification emails turns off that Settings choice", () => {
    expect(readTracking({ RecordType: "SubscriptionChange", Recipient: "A@b.c", MessageStream: "updates", SuppressSending: true, SuppressionReason: "ManualSuppression" })?.turnOff)
      .toEqual({ email: "a@b.c", choice: "update_post" });
    expect(readTracking({ RecordType: "SubscriptionChange", Recipient: "a@b.c", MessageStream: "notifications", SuppressSending: true, SuppressionReason: "SpamComplaint" })?.turnOff)
      .toEqual({ email: "a@b.c", choice: "notifications" });
    expect(readTracking({ RecordType: "SubscriptionChange", Recipient: "a@b.c", MessageStream: "updates", SuppressSending: false })?.turnOff).toBeNull();
    expect(readTracking({ RecordType: "SubscriptionChange", Recipient: "a@b.c", MessageStream: "account-and-sessions", SuppressSending: true, SuppressionReason: "HardBounce" })?.turnOff).toBeNull();
  });
});
