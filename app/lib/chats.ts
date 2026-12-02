/** Limits and addresses for chats, shared by their server code and pages. */
export const CHAT_MESSAGE_MAX = 5000;
export const CHAT_PAGE = 50;
export const GROUP_NAME_MAX = 80;
/** The most people in a group, its creator included. */
export const GROUP_MAX = 50;

/**
 * The id of the chat that `url`'s page opens, and so reads the latest of: the other person's, or
 * a group's own.
 */
export function openChatWith(url: string | URL): string | null {
  const { pathname, searchParams } = new URL(url);
  const id = /^\/members\/chats\/(?:groups\/)?([0-9a-f-]{36})(?:\.data)?\/?$/.exec(pathname)?.[1];
  return id && !searchParams.has("before") ? id : null;
}

/** A message's id from a form or address, or null when it isn't one. */
export function readMessageId(value: unknown): number | null {
  const id = typeof value === "string" && /^\d{1,15}$/.test(value) ? Number(value) : 0;
  return id > 0 ? id : null;
}

/** A group's name as typed, or null when it's empty or too long. */
export function readGroupName(value: unknown): string | null {
  const name = typeof value === "string" ? value.replace(/\s+/g, " ").trim() : "";
  return name && [...name].length <= GROUP_NAME_MAX ? name : null;
}

/**
 * A chat picture's key, such as `chat/3f2a….gif`. They're kept under `chat/` in the media bucket
 * and served only to the people in the chat, never at the public /media/ address. Matches the
 * database's own check.
 */
export const CHAT_IMAGE_KEY = /^chat\/[0-9a-f-]{36}\.(png|jpg|jpeg|gif|webp)$/;

/** The address a chat picture shows from. */
export function chatImageUrl(key: string) {
  return `/members/chats/pictures/${key.slice("chat/".length)}`;
}
