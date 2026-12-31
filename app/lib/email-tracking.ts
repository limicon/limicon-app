/**
 * Postmark's tracking webhooks (docs/config-postmark.md → Tracking), read into what the app keeps:
 * an event on one sent email; for each stream, a change to whether Postmark sends to an address,
 * which for Newsletters decides who campaigns leave out; and for the Announcements and Notifications
 * streams, the Settings choice that Postmark stopping them turns off.
 */

/** The fields of Postmark's Delivery, Bounce, SpamComplaint, Open, Click and SubscriptionChange posts that the app reads. */
export type TrackingPayload = {
  RecordType?: string;
  MessageID?: string | null;
  Recipient?: string;
  Email?: string;
  MessageStream?: string;
  DeliveredAt?: string;
  BouncedAt?: string;
  ReceivedAt?: string;
  ChangedAt?: string;
  OriginalLink?: string;
  Type?: string;
  SuppressSending?: boolean;
  SuppressionReason?: string | null;
};

export type EmailEventKind = "delivery" | "open" | "click" | "bounce" | "spam" | "unsubscribe";

export type TrackingUpdate = {
  /** Postmark's id for the email the event is about, when it names one. */
  messageId: string | null;
  event: { kind: EmailEventKind; at: Date; link: string | null } | null;
  /** Postmark stopped sending one stream to `email`, or started again. */
  list:
    | { action: "remove"; email: string; stream: EmailStream; reason: "unsubscribe" | "spam" | "bounce" }
    | { action: "restore"; email: string; stream: EmailStream }
    | null;
  /**
   * The member's Settings choice to turn off, now Postmark won't send them that stream: new Announcements
   * posts, or every notification. Postmark sending again turns nothing back on; the member does.
   */
  turnOff: { email: string; choice: "update_post" | "notifications" } | null;
};

/** The Settings choice each stream members can be suppressed on stands for. */
const STREAM_CHOICE: Record<string, "update_post" | "notifications"> = { updates: "update_post", notifications: "notifications" };

/** The stream campaigns go through (app/lib/campaigns.ts). */
export const CAMPAIGN_STREAM = "newsletters";

/** The streams whose webhooks the app gets, so whose stopped addresses it records. Sign-in has none. */
export const EMAIL_STREAMS = ["newsletters", "updates", "notifications", "account-and-sessions"] as const;
export type EmailStream = (typeof EMAIL_STREAMS)[number];

const isStream = (value: string | undefined): value is EmailStream => EMAIL_STREAMS.includes(value as EmailStream);

function when(value: string | undefined): Date {
  const at = value ? new Date(value) : new Date();
  return Number.isNaN(at.getTime()) ? new Date() : at;
}

const SUPPRESSION: Record<string, "unsubscribe" | "spam" | "bounce"> = {
  ManualSuppression: "unsubscribe",
  SpamComplaint: "spam",
  HardBounce: "bounce",
};

/** What one webhook post means for the app, or null for a post it doesn't use. */
export function readTracking(payload: TrackingPayload): TrackingUpdate | null {
  const messageId = typeof payload.MessageID === "string" && payload.MessageID ? payload.MessageID : null;
  const email = (payload.Recipient ?? payload.Email ?? "").trim().toLowerCase() || null;
  switch (payload.RecordType) {
    case "Delivery":
      return { messageId, event: { kind: "delivery", at: when(payload.DeliveredAt), link: null }, list: null, turnOff: null };
    case "Open":
      return { messageId, event: { kind: "open", at: when(payload.ReceivedAt), link: null }, list: null, turnOff: null };
    case "Click":
      return { messageId, event: { kind: "click", at: when(payload.ReceivedAt), link: payload.OriginalLink?.slice(0, 2000) || null }, list: null, turnOff: null };
    case "Bounce":
      return { messageId, event: { kind: "bounce", at: when(payload.BouncedAt), link: null }, list: null, turnOff: null };
    case "SpamComplaint":
      return { messageId, event: { kind: "spam", at: when(payload.BouncedAt), link: null }, list: null, turnOff: null };
    case "SubscriptionChange": {
      const stream = isStream(payload.MessageStream) && email !== null ? payload.MessageStream : null;
      if (payload.SuppressSending === false) return { messageId: null, event: null, list: stream ? { action: "restore", email: email!, stream } : null, turnOff: null };
      const reason = SUPPRESSION[payload.SuppressionReason ?? ""];
      if (!reason) return null;
      return {
        messageId,
        // Bounces and complaints arrive as their own posts too; only an unsubscribe is counted from here.
        event: reason === "unsubscribe" ? { kind: "unsubscribe", at: when(payload.ChangedAt), link: null } : null,
        list: stream ? { action: "remove", email: email!, stream, reason } : null,
        turnOff: email && STREAM_CHOICE[payload.MessageStream ?? ""] ? { email, choice: STREAM_CHOICE[payload.MessageStream!]! } : null,
      };
    }
    default:
      return null;
  }
}
