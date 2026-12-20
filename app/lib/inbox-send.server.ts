import { BATCH_MAX, PostmarkError, sendBatch, sendEmail, type PostmarkEmail } from "./postmark.server";

/**
 * Sends an inbox email to one address, or to each person in a group as an email of their own, so
 * nobody sees the others' addresses. Answers how many Postmark refused; throws when none went, so
 * the caller can say it didn't send.
 */
export async function sendInboxEmail(token: string, to: string[], email: PostmarkEmail): Promise<{ refused: number }> {
  if (to.length === 0) throw new PostmarkError("Nobody to send to");
  if (to.length === 1) {
    await sendEmail(token, "account-and-sessions", { ...email, To: to[0]! }, { track: false });
    return { refused: 0 };
  }
  let refused = 0;
  for (let i = 0; i < to.length; i += BATCH_MAX) {
    const results = await sendBatch(token, "account-and-sessions", to.slice(i, i + BATCH_MAX).map((To) => ({ ...email, To })), { track: false });
    for (const result of results) {
      if (result.ErrorCode === 0) continue;
      refused += 1;
      console.error({ message: "Inbox group email refused", code: result.ErrorCode });
    }
  }
  if (refused === to.length) throw new PostmarkError("Postmark refused every address");
  return { refused };
}
