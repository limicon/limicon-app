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
};

export class PostmarkError extends Error {
  constructor(message: string, readonly status: number | null = null) {
    super(message);
  }
}

export async function sendEmail(
  serverToken: string,
  stream: PostmarkStream,
  email: PostmarkEmail,
  { track }: { track: boolean },
): Promise<void> {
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
    }),
  });
  if (!response.ok) {
    const body = (await response.json().catch(() => ({}))) as { ErrorCode?: number; Message?: string };
    throw new PostmarkError(`Postmark ${response.status} (${body.ErrorCode ?? "?"}): ${body.Message ?? "no message"}`, response.status);
  }
}
