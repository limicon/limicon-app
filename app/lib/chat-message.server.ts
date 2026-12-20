import { CHAT_IMAGE_KEY, CHAT_MESSAGE_MAX, readMessageId } from "~/lib/chats";
import { isEmoji } from "~/lib/reactions";
import type { RichDoc } from "~/lib/rich-text";
import { readSocialText } from "~/lib/social-text";

export type ReadMessage =
  | { ok: true; body: string; doc: RichDoc | null; imageKey: string | null }
  | { ok: false; problem: string };

/**
 * A chat message from its form: words, a picture, or both. The picture must be one the sender
 * uploaded, so nobody can pass on one from a chat they aren't in.
 */
export async function readChatMessage(form: FormData, media: Pick<R2Bucket, "head">, userId: string): Promise<ReadMessage> {
  const imageKey = String(form.get("imageKey") ?? "").trim() || null;
  const text = readSocialText(form.get("doc"), {
    kind: "message", max: CHAT_MESSAGE_MAX, empty: "Write a message or add a picture first.", allowEmpty: imageKey !== null,
  });
  if (!text.ok) return text;
  if (imageKey) {
    const stored = CHAT_IMAGE_KEY.test(imageKey) ? await media.head(imageKey) : null;
    if (stored?.customMetadata?.uploadedBy !== userId) return { ok: false, problem: "Upload the picture again." };
  }
  return { ...text, imageKey };
}

/** A reaction to a chat message from its form, or null when it isn't one emoji. A null `reaction` takes theirs back. */
export function readChatReaction(form: FormData): { messageId: number; reaction: string | null } | null {
  const messageId = readMessageId(form.get("message"));
  const reaction = form.get("emoji") || null;
  return messageId !== null && (reaction === null || isEmoji(reaction)) ? { messageId, reaction } : null;
}
