/**
 * Sends one email through Postmark's API (docs/config-postmark.md), over `fetch` so it runs in the
 * Worker. Every call names its stream: Postmark's docs disagree on the default.
 */

export type PostmarkStream = "account-and-sessions" | "notifications" | "updates" | "newsletters";

export type PostmarkEmail = {
  From: string;
  To: string;
  ReplyTo?: string;
  Subject: string;
  TextBody: string;
  HtmlBody?: string;
  /** Files attached, each base64 (app/lib/email-answers.ts). */
  Attachments?: { Name: string; Content: string; ContentType: string }[];
};

/** One message in a batch: an email with its own stream, tracking and metadata. */
export type BatchMessage = PostmarkEmail & { Metadata?: Record<string, string> };

/** What Postmark answered for one message of a batch, in the batch's order. ErrorCode 0 is sent. */
export type BatchResult = { ErrorCode: number; Message: string; MessageID?: string; To?: string };

/** Postmark's batch API takes at most this many messages a call. */
export const BATCH_MAX = 500;

export class PostmarkError extends Error {
  constructor(message: string, readonly status: number | null = null) {
    super(message);
  }
}

export async function sendEmail(
  serverToken: string,
  stream: PostmarkStream,
  email: PostmarkEmail,
  { track, metadata }: { track: boolean; metadata?: Record<string, string> },
): Promise<string | null> {
  const response = await fetch("https://api.postmarkapp.com/email", {
    method: "POST",
    headers: {
      Accept: "application/json",
      "Content-Type": "application/json",
      "X-Postmark-Server-Token": serverToken,
    },
    body: JSON.stringify({
      ...email,
      MessageStream: stream,
      TrackOpens: track,
      TrackLinks: track ? "HtmlAndText" : "None",
      ...(metadata ? { Metadata: metadata } : {}),
    }),
  });
  if (!response.ok) {
    const body = (await response.json().catch(() => ({}))) as { ErrorCode?: number; Message?: string };
    throw new PostmarkError(`Postmark ${response.status} (${body.ErrorCode ?? "?"}): ${body.Message ?? "no message"}`, response.status);
  }
  // Postmark's id for the message, which its tracking reports name.
  const sent = (await response.json().catch(() => ({}))) as { MessageID?: string };
  return sent.MessageID ?? null;
}

/**
 * Sends up to `BATCH_MAX` messages in one call through Postmark's batch API. Postmark answers 200
 * even when some messages fail, with one result per message in order, so callers check each.
 */
export async function sendBatch(
  serverToken: string,
  stream: PostmarkStream,
  messages: BatchMessage[],
  { track }: { track: boolean },
): Promise<BatchResult[]> {
  if (messages.length === 0) return [];
  if (messages.length > BATCH_MAX) throw new Error(`A batch holds at most ${BATCH_MAX} messages`);
  const response = await fetch("https://api.postmarkapp.com/email/batch", {
    method: "POST",
    headers: {
      Accept: "application/json",
      "Content-Type": "application/json",
      "X-Postmark-Server-Token": serverToken,
    },
    body: JSON.stringify(
      messages.map((message) => ({
        ...message,
        MessageStream: stream,
        TrackOpens: track,
        TrackLinks: track ? "HtmlAndText" : "None",
      })),
    ),
  });
  if (!response.ok) {
    const body = (await response.json().catch(() => ({}))) as { ErrorCode?: number; Message?: string };
    throw new PostmarkError(`Postmark ${response.status} (${body.ErrorCode ?? "?"}): ${body.Message ?? "no message"}`, response.status);
  }
  return (await response.json()) as BatchResult[];
}

/**
 * Lets Postmark send one stream to an address again, which takes it off that stream's suppression
 * list. Postmark refuses for an address that marked its email as spam. Says whether it was lifted.
 */
export async function deleteSuppression(serverToken: string, stream: PostmarkStream, email: string): Promise<boolean> {
  const response = await fetch(`https://api.postmarkapp.com/message-streams/${encodeURIComponent(stream)}/suppressions/delete`, {
    method: "POST",
    headers: { Accept: "application/json", "Content-Type": "application/json", "X-Postmark-Server-Token": serverToken },
    body: JSON.stringify({ Suppressions: [{ EmailAddress: email }] }),
  });
  if (!response.ok) {
    const body = (await response.json().catch(() => ({}))) as { ErrorCode?: number; Message?: string };
    throw new PostmarkError(`Postmark ${response.status} (${body.ErrorCode ?? "?"}): ${body.Message ?? "no message"}`, response.status);
  }
  const result = (await response.json().catch(() => ({}))) as { Suppressions?: { Status?: string }[] };
  return result.Suppressions?.[0]?.Status === "Deleted";
}
