/**
 * Postmark's tracking webhooks (docs/config-postmark.md → Tracking), read into what the app keeps:
 * an event on one sent email, and for the Newsletters stream, which campaigns use, a change to who
 * campaigns leave out.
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
  /** For the campaigns' stream: stop sending campaigns to `email`, or start again. */
  list: { action: "remove"; email: string; reason: "unsubscribe" | "spam" | "bounce" } | { action: "restore"; email: string } | null;
};

/** The stream campaigns go through (app/lib/campaigns.ts). */
export const CAMPAIGN_STREAM = "newsletters";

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
      return { messageId, event: { kind: "delivery", at: when(payload.DeliveredAt), link: null }, list: null };
    case "Open":
      return { messageId, event: { kind: "open", at: when(payload.ReceivedAt), link: null }, list: null };
    case "Click":
      return { messageId, event: { kind: "click", at: when(payload.ReceivedAt), link: payload.OriginalLink?.slice(0, 2000) || null }, list: null };
    case "Bounce":
      return { messageId, event: { kind: "bounce", at: when(payload.BouncedAt), link: null }, list: null };
    case "SpamComplaint":
      return { messageId, event: { kind: "spam", at: when(payload.BouncedAt), link: null }, list: null };
    case "SubscriptionChange": {
      const onCampaigns = payload.MessageStream === CAMPAIGN_STREAM && email !== null;
      if (payload.SuppressSending === false) return { messageId: null, event: null, list: onCampaigns ? { action: "restore", email: email! } : null };
      const reason = SUPPRESSION[payload.SuppressionReason ?? ""];
      if (!reason) return null;
      return {
        messageId,
        // Bounces and complaints arrive as their own posts too; only an unsubscribe is counted from here.
        event: reason === "unsubscribe" ? { kind: "unsubscribe", at: when(payload.ChangedAt), link: null } : null,
        list: onCampaigns ? { action: "remove", email: email!, reason } : null,
      };
    }
    default:
      return null;
  }
}
